// The learning game in the browser: the quest list on the left, and the
// quest, review and notebook in the right column. Nothing here moves on its
// own; every change follows something you clicked, typed or ran.

import { esc } from './util.js';
import { play } from './sound.js';

const $ = (s) => document.querySelector(s);

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}

const TIERS = {
  local: 'Changes a setting on your network',
  policy: 'Changes your tailnet policy',
  exposes: 'Exposes a service',
};
const OVERLAYS = {
  macflags: 'New on the map: devices with a made-up MAC address get a small diamond.',
  nat: 'New on the map: your NAT type is written above you.',
  handshake: 'New on the map: tailnet machines show how long ago they last handshaked with you.',
};
const STATUS = { done: '✓', pending: '◐', active: '●', ready: '○', waiting: '…', locked: '·' };
const paras = (t) => esc(t ?? '').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

export function initLearn({ scope, state, render, select }) {
  const L = {
    overview: null,
    mode: null,        // 'quest' | 'review' | 'notebook' | null
    quest: null,       // the quest view from the server
    reply: null,       // the last answer's response
    output: null,      // { shown, output } from Run
    picks: {},         // per-item picks for predict, classify and evidence
    review: null,
    reviewReply: null,
    notebook: null,
    busy: false,
    arcOpen: {},       // arcs you folded or unfolded yourself
    error: null,
  };

  // ---------------------------------------------------------- overview --

  async function refresh() {
    try { L.overview = await api('/api/learn'); } catch { return; }
    renderList();
    syncOverlays();
  }

  function syncOverlays() {
    state.overlays = new Set(L.overview?.overlays ?? []);
    render();
  }

  function renderList() {
    const o = L.overview;
    const el = $('#learn');
    if (!o) { el.innerHTML = ''; return; }
    const due = o.review.due;
    const head = `<div class="learn-head">
      <h2 id="learn-h">Learn</h2>
      <div class="learn-tools">
        <button type="button" class="chip" data-learn="review" ${due ? '' : 'disabled'}>${due ? `Review: ${due} due` : 'No reviews due'}</button>
        <button type="button" class="chip" data-learn="notebook">Notebook</button>
      </div></div>`;
    const arcs = o.arcs.map((a) => {
      const done = a.quests.filter((q) => q.status === 'done' && !q.optional).length;
      const total = a.quests.filter((q) => !q.optional).length;
      const rows = a.quests.map((q) => {
        const cur = L.mode === 'quest' && L.quest?.id === q.id;
        const note = q.status === 'locked' ? `After ${q.after.join(' and ')}`
          : q.status === 'waiting' || (q.status === 'active' && q.waiting) ? q.waiting
          : q.status === 'pending' ? 'Waiting to grade your prediction'
          : q.status === 'active' ? `Step ${q.step + 1} of ${q.steps}`
          : q.blurb;
        return `<li><button type="button" class="quest-row is-${q.status}" data-quest="${esc(q.id)}" ${cur ? 'aria-current="true"' : ''} ${q.status === 'locked' ? 'aria-disabled="true"' : ''}>
          <span class="q-mark" aria-hidden="true">${STATUS[q.status]}</span>
          <span class="q-title">${esc(q.title)}${q.capstone ? ' <i>capstone</i>' : ''}${q.optional ? ' <i>optional</i>' : ''}${q.tier !== 'observe' ? ' <i class="warn">changes a setting</i>' : ''}${q.graded ? ' <i class="new">graded</i>' : ''}</span>
          <span class="q-note">${esc(note)}</span></button></li>`;
      }).join('');
      // Arcs with something to do now stay open; finished or locked ones fold.
      const live = a.quests.some((q) => ['active', 'ready', 'waiting', 'pending'].includes(q.status) && !q.optional) || a.quests.some((q) => q.graded);
      const openArc = L.arcOpen[a.id] ?? live;
      return `<section class="arc"><h3><button type="button" class="arc-toggle" data-arc="${a.id}" aria-expanded="${openArc}">${esc(a.title)} <small>${done} of ${total}</small></button></h3>
        ${openArc ? `<p class="arc-blurb">${esc(a.blurb)}</p><ol class="quest-list">${rows}</ol>` : ''}</section>`;
    }).join('');
    el.innerHTML = head + arcs;
  }

  // -------------------------------------------------------------- pane --

  function open(mode) {
    L.mode = mode;
    $('#quest').hidden = !mode;
    if (mode) { state.selected = null; render(); }
    syncPane();
  }

  // The right column shows the quest unless a dossier is open on top of it.
  function syncPane() {
    const showQuest = !!L.mode && !state.selected;
    $('#quest').hidden = !showQuest;
    $('#dossier').hidden = showQuest;
    state.picking = showQuest && currentStep()?.format === 'point';
    document.body.classList.toggle('picking', !!state.picking);
  }

  function currentStep() {
    if (L.mode === 'quest') return L.quest?.step ?? null;
    if (L.mode === 'review') return L.reviewReply?.done ? null : L.review?.step ?? null;
    return null;
  }

  function setTargets(ids) {
    state.targets = new Set((ids ?? []).map((id) => (id === `lan:${state.snap?.devices.find((d) => d.self)?.key}` ? 'self' : id)));
    state.targetColor = null;
    render();
  }

  function cmdBlock(cmd, output) {
    if (!cmd) return '';
    return `<div class="cmd"><code>$ ${esc(cmd.shown)}</code><button type="button" class="chip" data-learn="run" ${L.busy ? 'disabled' : ''}>Run</button></div>
      ${output ? `<pre class="out">${esc(output.output || '(no output)')}</pre>` : ''}`;
  }

  function choiceRow(name, choices, picked) {
    return `<div class="choices" role="group">${choices.map((c) => `<button type="button" class="chip" data-pick="${esc(name)}" data-val="${esc(c.id)}" aria-pressed="${picked === c.id}">${esc(c.text)}</button>`).join('')}</div>`;
  }

  function stepHtml(step) {
    const p = L.picks;
    const prompt = step.prompt ? `<p class="prompt">${esc(step.prompt)}</p>` : '';
    const cmd = cmdBlock(step.cmd, L.output);
    switch (step.format) {
      case 'info':
        return `${step.simulated ? '<p class="sim">Simulated: a recording from another network. Nothing here is on your map.</p>' : ''}
          <div class="${step.warn ? 'warnbox' : ''} ${step.simulated ? 'simbox' : ''}">${paras(step.text)}</div>${cmd}
          <div class="step-actions"><button type="button" class="chip go" data-learn="continue">Continue</button></div>`;
      case 'mc':
        return `${prompt}${cmd}<ol class="mc">${step.options.map((o) => `<li><button type="button" class="opt" data-answer="${esc(o.id)}">${esc(o.text)}</button></li>`).join('')}</ol>`;
      case 'value':
      case 'report':
        return `${prompt}${cmd}<form class="value-form" data-learn-form="value"><input name="v" autocomplete="off" spellcheck="false" placeholder="${esc(step.placeholder ?? '')}" aria-label="Your answer"><button class="chip go">Check</button></form>`;
      case 'point':
        return `${prompt}<p class="pick-hint">Click a node on the map. Shift-drag pans; dragging empty space turns the map.</p>`;
      case 'predict': {
        const lock = step.later ? 'Lock in' : 'Lock in my prediction';
        if (step.items) {
          return `${prompt}${step.items.map((it) => `<div class="pred-item"><span>${esc(it.text)}</span>${choiceRow(it.id, step.choices, p[it.id])}</div>`).join('')}
            <div class="step-actions"><button type="button" class="chip go" data-learn="lock" ${L.busy ? 'disabled' : ''}>${lock}</button></div>`;
        }
        return `${prompt}${choiceRow('_', step.options, p._)}
          <p class="muted small">${step.later ? 'Roundtrip grades this on a later day.' : 'Your prediction is saved before anything is revealed.'}</p>
          <div class="step-actions"><button type="button" class="chip go" data-learn="lock" ${p._ && !L.busy ? '' : 'disabled'}>${lock}</button></div>`;
      }
      case 'classify':
        return `${prompt}${cmd}${step.items.map((it) => `<div class="pred-item"><span>${esc(it.text)}</span>
          <select data-pick-select="${esc(it.id)}"><option value="">Choose…</option>${step.choices.map((c) => `<option value="${esc(c.id)}" ${p[it.id] === c.id ? 'selected' : ''}>${esc(c.text)}</option>`).join('')}</select></div>`).join('')}
          <div class="step-actions"><button type="button" class="chip go" data-learn="classify">Check</button></div>`;
      case 'explain':
        if (step.rubric) {
          return `${prompt}<p class="draft">${esc(step.draft)}</p>
            <h4>Model answer</h4><div class="model">${paras(step.model)}</div>
            <h4>Does yours…</h4><ul class="rubric">${step.rubric.map((r, i) => `<li><label><input type="checkbox" data-tick="${i}"> ${esc(r)}</label></li>`).join('')}</ul>
            <form data-learn-form="explain2"><textarea name="t" rows="5" aria-label="Your explanation">${esc(step.draft)}</textarea>
            <p class="muted small">Edit yours if something is missing, tick what it covers, then save it.</p>
            <button class="chip go">Save to notebook</button></form>`;
        }
        return `${prompt}${step.context ? paras(step.context) : ''}<form data-learn-form="explain"><textarea name="t" rows="5" aria-label="Your explanation" placeholder="In your own words…"></textarea>
          <button class="chip go">Compare with the model answer</button></form>`;
      case 'state':
        return `${step.warn ? `<p class="warnline">${esc(step.warn)}</p>` : ''}${prompt}${cmd}
          <div class="step-actions"><button type="button" class="chip go" data-learn="check" ${L.busy ? 'disabled' : ''}>Check</button></div>`;
      case 'evidence':
        return `${prompt}${step.items.map((it) => {
          const a = p[it.id] ?? {};
          return `<fieldset class="evid"><legend><button type="button" class="linkish" data-sel="${esc(it.node)}">${esc(it.text)}</button></legend>
            <select data-evid-type="${esc(it.id)}"><option value="">What is it?</option>${step.types.map((t) => `<option ${a.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <div class="clues">${step.clues.map(([k, label]) => `<label><input type="checkbox" data-evid-clue="${esc(it.id)}" value="${k}" ${a.clues?.includes(k) ? 'checked' : ''}> ${esc(label)}</label>`).join('')}</div></fieldset>`;
        }).join('')}<div class="step-actions"><button type="button" class="chip go" data-learn="evidence">Check</button></div>`;
      default:
        return prompt;
    }
  }

  function feedbackHtml(res, { passed } = {}) {
    if (!res) return '';
    if (res.invalid) return `<div class="fb fb-hint">${esc(res.invalid)}</div>`;
    if (res.rubric === true) return '';
    const cls = res.waiting ? 'fb-wait' : res.pending ? 'fb-wait' : res.correct ? 'fb-ok' : res.prediction ? 'fb-surprise' : 'fb-no';
    if (passed && !res.text && !res.output) return '';
    const head = res.waiting ? 'Not yet' : res.pending ? 'Locked in' : res.prediction ? (res.correct ? 'As you predicted' : 'A surprise') : res.correct ? 'Right' : 'Not quite: try again';
    return `<div class="fb ${cls}"><b>${head}</b><div class="fb-text">${esc(res.text ?? '')}</div>
      ${res.output ? `<pre class="out">${esc(res.output)}</pre>` : ''}${res.next ? `<p class="muted small">${esc(res.next)}</p>` : ''}</div>`;
  }

  function renderPane() {
    syncPane();
    const el = $('#quest');
    if (!L.mode) { el.innerHTML = ''; return; }
    let html = `<button type="button" class="back" data-learn="close">Close</button>`;
    if (L.error) html += `<div class="fb fb-hint">${esc(L.error)}</div>`;

    if (L.mode === 'quest' && L.quest) {
      const q = L.quest;
      const arc = L.overview?.arcs.find((a) => a.id === q.arc);
      html += `<p class="q-arc">${esc(arc?.title ?? '')}</p><h2 class="callsign">${esc(q.title)}</h2>`;
      if (q.tier && q.tier !== 'observe') html += `<p class="warnline">${esc(TIERS[q.tier])}. Optional: skip it if you’d rather not.</p>`;
      if (q.status === 'new') {
        html += `${paras(q.blurb)}<div class="step-actions"><button type="button" class="chip go" data-learn="start">Start</button></div>`;
      } else {
        const r = L.reply;
        if (r?.passed) html += `<div class="passed">${feedbackHtml(r.passed.result, { passed: true })}</div>`;
        if (r?.mastered) html += `<p class="recog">Concept understood: <b>${esc(r.mastered)}</b>. It joins your reviews.</p>`;
        if (q.step) {
          html += `<div class="step"><p class="step-n">Step ${q.index + 1} of ${q.total}${q.step.concept ? `, ${esc(q.step.concept)}` : ''}</p>${stepHtml(q.step)}</div>`;
          if (r && !r.passed) html += feedbackHtml(r.result);
        } else if (q.status === 'pending') {
          html += `<div class="done"><p>All steps done. Your prediction “${esc(q.later?.prompt ?? '')}” is locked; Roundtrip grades it on a later day and this quest completes then.</p></div>`;
        } else {
          if (q.later?.result) html += `<div class="passed"><p class="muted small">Your earlier prediction: ${esc(q.later.prompt)}</p>${feedbackHtml({ ...q.later.result, prediction: true })}</div>`;
          html += `<div class="done"><p>Quest complete.</p>${r?.recognition ? `<p class="recog">Field record: <b>${esc(r.recognition.name)}</b>. ${esc(r.recognition.text)}</p>` : ''}
            ${r?.overlay ? `<p class="recog">${esc(OVERLAYS[r.overlay] ?? '')}</p>` : ''}
            <div class="step-actions"><button type="button" class="chip" data-learn="list">Back to quests</button><button type="button" class="chip" data-learn="restart">Do it again</button></div></div>`;
        }
      }
    }

    if (L.mode === 'review') {
      html += `<p class="q-arc">Review</p>`;
      const it = L.review;
      if (!it) html += `<h2 class="callsign">All caught up</h2><p>Nothing is due. Reviews come back on a widening schedule: 1, 3, 7, 16 and 35 days.</p>`;
      else {
        html += `<h2 class="callsign">${esc(it.concept)}</h2><p class="muted small">From “${esc(it.from)}”, with today’s data.</p>`;
        const rr = L.reviewReply;
        if (rr?.done) html += `${feedbackHtml(rr.result)}<div class="step-actions"><button type="button" class="chip go" data-learn="review">${L.overview?.review.due ? 'Next review' : 'Finish'}</button></div>`;
        else html += `<div class="step">${stepHtml(it.step)}</div>${feedbackHtml(rr?.result)}`;
      }
    }

    if (L.mode === 'notebook' && L.notebook) {
      const nb = L.notebook;
      html += `<h2 class="callsign">Notebook</h2>`;
      html += `<h3>Field record</h3>${nb.recognitions.length ? `<ul class="record">${nb.recognitions.map((r) => `<li><b>${esc(r.name)}</b>. ${esc(r.text)}</li>`).join('')}</ul>` : '<p class="muted">Empty for now. Capstones add to it.</p>'}`;
      const byState = (s) => nb.concepts.filter((c) => c.state === s);
      html += `<h3>Concepts</h3><dl class="facts">${[...byState('mastered'), ...byState('learning')].map((c) => `<dt>${esc(c.name)}</dt><dd>${c.state === 'mastered' ? 'understood' : 'learning'}${c.due ? `, review ${new Date(c.due) <= new Date() ? 'due' : `on ${new Date(c.due).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}` : c.state === 'mastered' ? ', retired' : ''}</dd>`).join('') || '<dt>None yet</dt><dd></dd>'}</dl>
        <p class="muted small">${byState('new').length} concepts still to meet.</p>`;
      html += `<h3>In your own words</h3>${nb.notes.length ? nb.notes.map((n) => `<div class="note"><p class="muted small">${esc(n.questTitle ?? '')}: ${esc(n.prompt ?? '')}</p>${paras(n.text)}</div>`).join('') : '<p class="muted">Explanations you write in quests are kept here.</p>'}`;
    }

    el.innerHTML = html;
    el.querySelector('input[name="v"], textarea')?.focus({ preventScroll: true });
    // Point at the evidence on the map.
    const step = currentStep();
    const res = L.mode === 'review' ? L.reviewReply?.result : L.reply?.passed?.result ?? L.reply?.result;
    setTargets(res?.highlight?.length ? res.highlight : step?.highlight ?? []);
    renderList();
  }

  // ----------------------------------------------------------- actions --

  async function act(fn) {
    if (L.busy) return;
    L.busy = true; L.error = null;
    renderPane();
    try { await fn(); } catch (err) { L.error = err.message; }
    L.busy = false;
    renderPane();
  }

  const openQuest = (id) => act(async () => {
    L.reply = null; L.output = null; L.picks = {};
    L.quest = (await api(`/api/learn/quest?id=${encodeURIComponent(id)}`)).quest;
    open('quest');
  });

  const start = (restart = false) => act(async () => {
    L.reply = null; L.output = null; L.picks = {};
    L.quest = (await api('/api/learn/start', { id: L.quest.id, restart })).quest;
    refresh();
  });

  async function answer(value) {
    await act(async () => {
      if (L.mode === 'review') {
        L.reviewReply = await api('/api/learn/review', { answer: value });
        if (L.reviewReply.done) refresh();
        return;
      }
      const r = await api('/api/learn/answer', { id: L.quest.id, answer: value });
      const advanced = r.quest.index !== L.quest.index || r.done;
      L.reply = r;
      L.quest = r.quest;
      if (advanced) { L.output = null; L.picks = {}; }
      if (r.result?.correct === false && !r.result.prediction && !r.result.waiting) play('tick');
      if (advanced) play(r.done ? 'unlock' : 'select');
      if (advanced) refresh();
    });
  }

  const run = () => act(async () => { L.output = await api('/api/learn/run', { id: L.quest.id }); });

  const startReview = () => act(async () => {
    L.reviewReply = null; L.picks = {};
    L.review = (await api('/api/learn/review')).item;
    open('review');
  });

  const openNotebook = () => act(async () => { L.notebook = await api('/api/learn/notebook'); open('notebook'); });

  function close() {
    L.mode = null; L.reply = null; L.output = null; L.review = null; L.reviewReply = null;
    setTargets([]);
    renderPane();
  }

  // ------------------------------------------------------------ events --

  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-quest]');
    if (q) {
      if (q.getAttribute('aria-disabled') === 'true') return;
      return openQuest(q.dataset.quest);
    }
    const arc = e.target.closest('[data-arc]');
    if (arc) {
      L.arcOpen[arc.dataset.arc] = arc.getAttribute('aria-expanded') !== 'true';
      return renderList();
    }
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      L.picks[pk.dataset.pick] = pk.dataset.val;
      play('tick');
      return renderPane();
    }
    const opt = e.target.closest('[data-answer]');
    if (opt) return answer(opt.dataset.answer);
    const b = e.target.closest('[data-learn]');
    if (!b) return;
    const step = currentStep();
    switch (b.dataset.learn) {
      case 'review': return startReview();
      case 'notebook': return openNotebook();
      case 'close': return close();
      case 'list': return close();
      case 'start': return start(false);
      case 'restart': return start(true);
      case 'run': return run();
      case 'continue': return answer(true);
      case 'check': return answer(true);
      case 'lock': return answer(step.items ? { ...L.picks } : L.picks._);
      case 'classify': return answer({ ...L.picks });
      case 'evidence': return answer({ ...L.picks });
      case 'return': select(null); return;
      default:
    }
  });

  document.addEventListener('change', (e) => {
    const s = e.target.closest('[data-pick-select]');
    if (s) { L.picks[s.dataset.pickSelect] = s.value; return; }
    const t = e.target.closest('[data-evid-type]');
    if (t) { (L.picks[t.dataset.evidType] ??= { clues: [] }).type = t.value; return; }
    const c = e.target.closest('[data-evid-clue]');
    if (c) {
      const a = (L.picks[c.dataset.evidClue] ??= { clues: [] });
      a.clues = c.checked ? [...new Set([...a.clues, c.value])] : a.clues.filter((x) => x !== c.value);
    }
  });

  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-learn-form]');
    if (!f) return;
    e.preventDefault();
    const kind = f.dataset.learnForm;
    if (kind === 'value') return answer(f.elements.v.value);
    if (kind === 'explain') return answer({ text: f.elements.t.value });
    if (kind === 'explain2') {
      const ticks = [...$('#quest').querySelectorAll('[data-tick]')].map((x) => x.checked);
      return answer({ text: f.elements.t.value, ticks });
    }
  });

  setInterval(refresh, 60_000);
  refresh();

  return {
    refresh,
    // A click on the map during a "click the node" step answers it.
    pick(id) {
      if (!state.picking || !id) return false;
      answer(id);
      return true;
    },
    // When a dossier opens over a quest, offer the way back.
    returnBar() {
      return L.mode && state.selected ? `<button type="button" class="back return" data-learn="return">Return to ${L.mode === 'quest' ? `quest: ${esc(L.quest?.title ?? '')}` : L.mode}</button>` : '';
    },
    syncPane,
    hide() { if (L.mode) close(); },
    get open() { return !!L.mode; },
  };
}
