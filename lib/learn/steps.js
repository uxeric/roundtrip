// Step builders. A step has make(env, ctx) → { view, expected } or null to
// skip, and check(answer, expected, env, ctx) → result. `view` goes to the
// browser; `expected` stays on the server, so a prediction is locked before
// anything is revealed. Results carry feedback that explains why and the
// map nodes that prove it.
//
// A first wrong answer gets a hint about why that choice is wrong; the right
// answer is only revealed on the second miss, so a retry still means something.

import { normalise } from './net.js';

const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

// Plain explanation or worked example, optionally with a command to run.
export function info(id, build) {
  return {
    id, format: 'info',
    make(env, ctx) {
      const v = build(env, ctx);
      return v ? { view: { format: 'info', ...v } } : null;
    },
    check: () => ({ correct: true }),
  };
}

// Three options built from misconceptions; each wrong one explains itself.
export function mc(id, concept, build, { review = true } = {}) {
  return {
    id, concept, format: 'mc', review,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q) return null;
      const options = q.keepOrder ? q.options : shuffle(q.options);
      return {
        view: { format: 'mc', prompt: q.prompt, options: options.map((o) => ({ id: o.id, text: o.text })), highlight: q.highlight ?? [], cmd: q.cmd },
        expected: { options, highlight: q.answerHighlight ?? q.highlight ?? [] },
      };
    },
    check(answer, ex, env, ctx, misses = 0) {
      const o = ex.options.find((x) => x.id === answer);
      if (!o) return { invalid: 'Pick one of the options.' };
      const right = ex.options.find((x) => x.correct);
      if (o.correct) return { correct: true, text: o.why, highlight: ex.highlight };
      return misses ? { correct: false, text: `${o.why} The answer: ${right.text}. ${right.why}`, highlight: ex.highlight } : { correct: false, text: o.why };
    },
  };
}

// A typed value checked against live data, with equivalent forms accepted.
export function value(id, concept, build, { review = true } = {}) {
  return {
    id, concept, format: 'value', review,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q) return null;
      return {
        view: { format: 'value', prompt: q.prompt, placeholder: q.placeholder ?? '', cmd: q.cmd, highlight: q.highlight ?? [] },
        expected: { answers: q.answers.map(normalise), shown: q.answers[0], why: q.why, hint: q.hint, highlight: q.answerHighlight ?? [] },
      };
    },
    check(answer, ex, env, ctx, misses = 0) {
      const a = normalise(answer).replace(/,/g, '');
      if (!a) return { invalid: 'Type an answer first.' };
      const ok = ex.answers.includes(a);
      if (ok) return { correct: true, text: ex.why, highlight: ex.highlight };
      return misses ? { correct: false, text: `The answer is ${ex.shown}. ${ex.why}`, highlight: ex.highlight } : { correct: false, text: ex.hint ?? 'Not that. Look again at the data above and try once more.' };
    },
  };
}

// Click the node on the map.
export function point(id, concept, build, { review = true } = {}) {
  return {
    id, concept, format: 'point', review,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q || !q.targets.length) return null;
      return {
        view: { format: 'point', prompt: q.prompt },
        expected: { targets: q.targets, why: q.why, hint: q.hint, wrong: q.wrong ?? {} },
      };
    },
    check(answer, ex, env, ctx, misses = 0) {
      if (!answer) return { invalid: 'Click a node on the map.' };
      if (ex.targets.includes(answer)) return { correct: true, text: ex.why, highlight: ex.targets };
      const wrong = ex.wrong[answer] ?? 'Not that one.';
      return misses ? { correct: false, text: `${wrong} ${ex.why}`, highlight: ex.targets } : { correct: false, text: `${wrong} ${ex.hint ?? 'Look again and click another.'}` };
    },
  };
}

// Commit to a prediction, then see what really happens. The prediction is
// stored before the reveal and the step always moves on: predictions are for
// noticing surprise, not for retrying. `judge` reads the reveal (often a
// command's output) and returns { actual, text, highlight }.
export function predict(id, concept, build, judge) {
  return {
    id, concept, format: 'predict', review: false, predict: true,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q) return null;
      return {
        view: { format: 'predict', prompt: q.prompt, options: q.options.map((o) => ({ id: o.id, text: o.text })), items: q.items, choices: q.choices, highlight: q.highlight ?? [], revealCmd: q.cmd ? true : undefined },
        expected: q,
      };
    },
    async check(answer, ex, env, ctx) {
      const items = ex.items;
      if (items ? !items.every((it) => answer?.[it.id]) : !ex.options.some((o) => o.id === answer)) return { invalid: 'Make a prediction for each one first.' };
      const r = await judge(answer, ex, env, ctx);
      return { correct: r.correct, prediction: true, text: r.text, highlight: r.highlight ?? [], output: r.output, shown: r.shown };
    },
  };
}

// Sort several items into categories, all at once.
export function classify(id, concept, build, { review = true } = {}) {
  return {
    id, concept, format: 'classify', review,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q || !q.items.length) return null;
      return {
        view: { format: 'classify', prompt: q.prompt, choices: q.choices, items: q.items.map((it) => ({ id: it.id, text: it.text })), cmd: q.cmd },
        expected: q,
      };
    },
    check(answer, ex, env, ctx, misses = 0) {
      if (!ex.items.every((it) => answer?.[it.id])) return { invalid: 'Sort every item first.' };
      const wrongCount = ex.items.filter((it) => answer[it.id] !== it.answer).length;
      if (wrongCount && !misses) return { correct: false, text: `${wrongCount} of ${ex.items.length} ${wrongCount === 1 ? 'is' : 'are'} sorted wrong. Look at each one again and try once more.` };
      const notes = ex.items.map((it) => {
        const ok = answer[it.id] === it.answer;
        return `${ok ? '✓' : '✗'} ${it.text}: ${ex.choices.find((c) => c.id === it.answer)?.text}. ${ok ? '' : it.why ?? ''}`.trim();
      });
      const correct = ex.items.every((it) => answer[it.id] === it.answer);
      return { correct, text: `${correct ? ex.why ?? 'All correct.' : 'Not quite.'}\n${notes.join('\n')}` };
    },
  };
}

// A short explanation in the learner's own words, then a model answer and a
// rubric they check themselves against. What they write goes in the notebook.
export function explain(id, concept, build) {
  return {
    id, concept, format: 'explain', review: false,
    make(env, ctx) {
      const q = build(env, ctx);
      if (!q) return null;
      return { view: { format: 'explain', prompt: q.prompt, context: q.context }, expected: { model: q.model, rubric: q.rubric, prompt: q.prompt } };
    },
    check(answer, ex) {
      const text = String(answer?.text ?? '').trim();
      if (text.length < 15) return { invalid: 'Write a sentence or two first.' };
      if (!Array.isArray(answer.ticks)) return { rubric: ex.rubric, model: ex.model };
      const all = ex.rubric.every((_, i) => answer.ticks[i]);
      return {
        correct: all,
        note: { prompt: ex.prompt, text },
        text: all ? 'Your explanation covers it. It’s saved in your notebook.' : 'Add what’s missing and check again. The model answer is there to compare with.',
        rubric: ex.rubric, model: ex.model,
      };
    },
  };
}

// The learner reads something the app can't see (the router's admin page)
// and reports it. Unverified unless other evidence agrees.
export function report(id, concept, build, judge) {
  return {
    id, concept, format: 'report', review: false,
    make(env, ctx) {
      const q = build(env, ctx);
      return q ? { view: { format: 'report', prompt: q.prompt, placeholder: q.placeholder ?? '' }, expected: q } : null;
    },
    check(answer, ex, env, ctx) {
      const a = String(answer ?? '').trim();
      if (!a) return { invalid: 'Type what you found, or “skip”.' };
      return judge(a, ex, env, ctx);
    },
  };
}

// Do something on the network, then press Check until the app sees it.
// `observe` returns { correct, text, highlight } and can run commands.
export function state(id, concept, build, observe, { tier } = {}) {
  return {
    id, concept, format: 'state', review: false, tier,
    make(env, ctx) {
      const q = build(env, ctx);
      return q ? { view: { format: 'state', prompt: q.prompt, cmd: q.cmd, warn: q.warn, highlight: q.highlight ?? [] }, expected: q } : null;
    },
    check: (answer, ex, env, ctx) => observe(ex, env, ctx),
  };
}

// A prediction graded on a later day. check() locks it; resolve() runs on
// later visits and returns null until it can be graded.
export function later(id, concept, build, resolve) {
  return {
    id, concept, format: 'later', review: false, predict: true,
    make(env, ctx) {
      const q = build(env, ctx);
      return q ? { view: { format: 'predict', prompt: q.prompt, options: q.options.map((o) => ({ id: o.id, text: o.text })), later: true }, expected: q } : null;
    },
    check(answer, ex) {
      if (!ex.options.some((o) => o.id === answer)) return { invalid: 'Make a prediction first.' };
      return { pending: true, text: ex.lockedText ?? 'Locked in. Roundtrip will grade it on a later day.' };
    },
    resolve,
  };
}
