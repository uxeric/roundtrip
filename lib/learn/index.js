// The learning game. Nothing here happens on its own: a quest only moves
// when you answer, run a command, or change something on your network and
// ask Roundtrip to check. Progress is concepts you've shown you understand,
// reviewed on a widening schedule, not points.
//
// Tables (in data/roundtrip.db):
//   learn_quests       one row per started quest: status, step, its context
//   learn_concepts     per concept: Leitner box, next review, evidence
//   learn_notes        your own explanations (the notebook)
//   learn_recognitions skills you showed, named once
//   learn_data         small values quests share (e.g. the WAN address you read)

import { ARCS, QUESTS, CONCEPTS } from './quests.js';
import { interfaces } from './net.js';
import { runCommand, describeCommand } from './commands.js';
import { netcheck } from '../collect.js';

const SCHEMA = `
DROP TABLE IF EXISTS xp_log;
DROP TABLE IF EXISTS achievements;
CREATE TABLE IF NOT EXISTS learn_quests (
  id TEXT PRIMARY KEY, status TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0,
  ctx TEXT NOT NULL DEFAULT '{}', started_at TEXT, done_at TEXT
);
CREATE TABLE IF NOT EXISTS learn_concepts (
  id TEXT PRIMARY KEY, box INTEGER NOT NULL DEFAULT 0, due TEXT,
  evidence TEXT NOT NULL DEFAULT '[]', mastered_at TEXT, last_at TEXT
);
CREATE TABLE IF NOT EXISTS learn_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, quest TEXT, prompt TEXT, text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learn_recognitions (id TEXT PRIMARY KEY, at TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS learn_data (key TEXT PRIMARY KEY, value TEXT);
`;

// Days until the next review, by box. A clean first pass starts in box 1
// (three days); a pass that took several tries starts in box 0 (tomorrow).
const LADDER = [1, 3, 7, 16, 35];
const DAY = 86_400_000;
const REVIEWS_PER_DAY = 10;
const today = (t = Date.now()) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(4, 0, 0, 0); return d.getTime(); };
const dueIn = (days) => new Date(startOfDay() + days * DAY).toISOString();

export class Learn {
  constructor(store, scanner, traffic) {
    this.db = store.db;
    this.db.exec(SCHEMA);
    this.scanner = scanner;
    this.traffic = traffic;
    const p = (sql) => this.db.prepare(sql);
    this.q = {
      quests: p('SELECT * FROM learn_quests'),
      quest: p('SELECT * FROM learn_quests WHERE id = ?'),
      saveQuest: p(`INSERT INTO learn_quests (id, status, step, ctx, started_at, done_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET status = excluded.status, step = excluded.step, ctx = excluded.ctx, done_at = excluded.done_at`),
      concepts: p('SELECT * FROM learn_concepts'),
      concept: p('SELECT * FROM learn_concepts WHERE id = ?'),
      saveConcept: p(`INSERT INTO learn_concepts (id, box, due, evidence, mastered_at, last_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET box = excluded.box, due = excluded.due, evidence = excluded.evidence, mastered_at = excluded.mastered_at, last_at = excluded.last_at`),
      notes: p('SELECT * FROM learn_notes ORDER BY id DESC'),
      addNote: p('INSERT INTO learn_notes (at, quest, prompt, text) VALUES (?, ?, ?, ?)'),
      recognitions: p('SELECT * FROM learn_recognitions ORDER BY at DESC'),
      addRecognition: p('INSERT OR IGNORE INTO learn_recognitions (id, at, name, text) VALUES (?, ?, ?, ?)'),
      data: p('SELECT value FROM learn_data WHERE key = ?'),
      setData: p('INSERT INTO learn_data (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
    };
    this.review = null;
  }

  // ------------------------------------------------------------ storage ----

  getData(key, fallback) {
    const r = this.q.data.get(key);
    return r ? JSON.parse(r.value) : fallback;
  }
  setData(key, value) { this.q.setData.run(key, JSON.stringify(value)); }

  row(id) {
    const r = this.q.quest.get(id);
    return r ? { ...r, ctx: JSON.parse(r.ctx) } : null;
  }
  save(r) { this.q.saveQuest.run(r.id, r.status, r.step, JSON.stringify(r.ctx), r.started_at, r.done_at ?? null); }

  env() {
    const snap = this.scanner.snapshot();
    const data = this.getData('shared', {});
    return {
      snap,
      ifaces: interfaces(),
      traffic: this.traffic.latest,
      data,
      run: (id, arg) => runCommand(id, arg, snap),
      netcheck: async () => { const n = await netcheck(); if (n) { this.scanner.ts.netcheck = n; this.scanner.ts.netcheckAt = Date.now(); } return n; },
    };
  }

  // ------------------------------------------------------------ overview ----

  doneSet() {
    return new Set(this.q.quests.all().filter((r) => r.status === 'done' || r.status === 'pending').map((r) => r.id));
  }

  statusOf(quest, row, done, env) {
    if (row?.status === 'done') return { status: 'done' };
    if (row?.status === 'pending') return { status: 'pending' };
    const missing = quest.requires.filter((r) => !done.has(r));
    if (missing.length) return { status: 'locked', after: missing.map((m) => QUESTS.get(m)?.title) };
    const waiting = quest.needs?.(env) ?? null;
    if (row?.status === 'active') return { status: 'active', waiting };
    return { status: waiting ? 'waiting' : 'ready', waiting };
  }

  // Predictions locked on an earlier day, graded once the network shows the answer.
  resolveLater(env) {
    const news = [];
    for (const r of this.q.quests.all()) {
      const ctx = JSON.parse(r.ctx);
      if (!ctx.later || ctx.later.result) continue;
      const quest = QUESTS.get(r.id);
      const step = quest.steps.find((s) => s.id === ctx.later.step);
      const res = step.resolve(ctx.later.answer, ctx.later.expected, env, ctx.later.ctx, Date.parse(ctx.later.at));
      if (!res) continue;
      ctx.later.result = { ...res, at: new Date().toISOString(), seen: false };
      if (res.correct) this.evidence(step.concept, 'later', 1);
      const row = { ...r, ctx };
      if (r.status === 'pending') { row.status = 'done'; row.done_at = new Date().toISOString(); }
      this.save(row);
      news.push(r.id);
    }
    return news;
  }

  overview() {
    const env = this.env();
    this.resolveLater(env);
    const rows = new Map(this.q.quests.all().map((r) => [r.id, { ...r, ctx: JSON.parse(r.ctx) }]));
    const done = this.doneSet();
    const arcs = ARCS.map((a) => ({
      id: a.id, title: a.title, blurb: a.blurb,
      quests: a.quests.map((q) => {
        const row = rows.get(q.id);
        const s = this.statusOf(q, row, done, env);
        return {
          id: q.id, title: q.title, blurb: q.blurb, tier: q.tier, optional: !!q.optional, capstone: !!q.capstone,
          ...s, step: row?.step ?? 0, steps: q.steps.length,
          graded: row?.ctx.later?.result && !row.ctx.later.result.seen ? row.ctx.later.result : null,
          waitingLater: row?.ctx.later && !row.ctx.later.result ? row.ctx.later.prompt : null,
        };
      }),
    }));
    const overlays = [...done].map((id) => QUESTS.get(id)?.overlay).filter(Boolean);
    return {
      arcs,
      concepts: this.concepts(),
      review: this.reviewStatus(),
      notes: this.q.notes.all().length,
      recognitions: this.q.recognitions.all().map((r) => ({ ...r })),
      overlays,
      active: [...rows.values()].find((r) => r.status === 'active')?.id ?? null,
    };
  }

  concepts() {
    const rows = new Map(this.q.concepts.all().map((r) => [r.id, r]));
    return Object.entries(CONCEPTS).map(([id, name]) => {
      const r = rows.get(id);
      return { id, name, state: !r ? 'new' : r.mastered_at ? 'mastered' : 'learning', due: r?.due ?? null, box: r?.box ?? null };
    });
  }

  // ------------------------------------------------------------ concepts ----

  // Record that a concept was shown, in a given format, after some attempts.
  evidence(concept, format, attempts) {
    if (!concept) return null;
    const now = new Date().toISOString();
    const r = this.q.concept.get(concept);
    const ev = r ? JSON.parse(r.evidence) : [];
    ev.push({ format, day: today(), attempts });
    const formats = new Set(ev.map((e) => e.format));
    const days = new Set(ev.map((e) => e.day));
    const mastered = r?.mastered_at ?? (formats.size >= 2 || days.size >= 2 ? now : null);
    let box = r?.box ?? (attempts > 1 ? 0 : 1);
    let due = r?.due ?? dueIn(LADDER[box]);
    this.q.saveConcept.run(concept, box, due, JSON.stringify(ev.slice(-30)), mastered, now);
    return !r?.mastered_at && mastered ? CONCEPTS[concept] : null;
  }

  // ------------------------------------------------------------ quests ----

  // Build the current step (skipping steps that don't apply to this network).
  async prepare(quest, row, env) {
    while (row.step < quest.steps.length) {
      const step = quest.steps[row.step];
      if (row.ctx.cur?.i === row.step) return;
      let made = null;
      try { made = step.make(env, row.ctx); } catch (err) { console.error(`learn: ${quest.id}/${step.id}:`, err.message); }
      if (made) {
        row.ctx.cur = { i: row.step, view: made.view, expected: made.expected ?? null, attempts: 0 };
        return;
      }
      row.step++;
    }
  }

  async finish(quest, row) {
    delete row.ctx.cur;
    const out = { done: true };
    if (row.ctx.later && !row.ctx.later.result) { row.status = 'pending'; } else { row.status = 'done'; row.done_at = new Date().toISOString(); }
    const rec = quest.recognition;
    if (rec && (!rec.live || row.ctx.live)) {
      const at = new Date().toISOString();
      if (this.q.addRecognition.run(rec.id, at, rec.name, rec.text).changes) out.recognition = { name: rec.name, text: rec.text };
    }
    if (quest.overlay) out.overlay = quest.overlay;
    return out;
  }

  view(quest, row) {
    const cur = row.ctx.cur;
    const step = cur ? quest.steps[cur.i] : null;
    const v = cur?.view;
    const cmd = v?.cmd ? { ...v.cmd, shown: describeCommand(v.cmd.id, v.cmd.arg) } : null;
    return {
      id: quest.id, title: quest.title, arc: quest.arc, tier: quest.tier, optional: !!quest.optional, capstone: !!quest.capstone,
      status: row.status, index: cur ? cur.i : row.step, total: quest.steps.length,
      step: v ? { ...v, cmd, concept: step.concept ? CONCEPTS[step.concept] : null, attempts: cur.attempts, rubric: cur.rubric ?? null, model: cur.model ?? null, draft: cur.draft ?? null } : null,
      later: row.ctx.later ? { prompt: row.ctx.later.prompt, result: row.ctx.later.result ?? null } : null,
    };
  }

  async open(id) {
    const quest = QUESTS.get(id);
    if (!quest) throw Object.assign(new Error('No such quest'), { code: 404 });
    const row = this.row(id);
    if (!row) return { quest: { id, title: quest.title, status: 'new', blurb: quest.blurb } };
    if (row.status === 'active') {
      const env = this.env();
      await this.prepare(quest, row, env);
      if (row.step >= quest.steps.length) await this.finish(quest, row);
      this.save(row);
    }
    if (row.ctx.later?.result && !row.ctx.later.result.seen) { row.ctx.later.result.seen = true; this.save(row); row.ctx.later.result.seen = false; }
    return { quest: this.view(quest, row) };
  }

  async start(id, { restart = false } = {}) {
    const quest = QUESTS.get(id);
    if (!quest) throw Object.assign(new Error('No such quest'), { code: 404 });
    const env = this.env();
    const existing = this.row(id);
    const s = this.statusOf(quest, existing, this.doneSet(), env);
    if (s.status === 'locked') throw Object.assign(new Error(`Finish ${s.after.join(' and ')} first.`), { code: 409 });
    if (s.waiting && !existing) throw Object.assign(new Error(s.waiting), { code: 409 });
    if (existing && !restart) return this.open(id);
    const row = { id, status: 'active', step: 0, ctx: restart || !existing ? {} : existing.ctx, started_at: existing?.started_at ?? new Date().toISOString(), done_at: null };
    if (restart && existing?.ctx.later?.result) row.ctx.later = existing.ctx.later;
    await this.prepare(quest, row, env);
    this.save(row);
    return { quest: this.view(quest, row) };
  }

  async run(id) {
    const quest = QUESTS.get(id);
    const row = this.row(id);
    const cmd = row?.status === 'active' ? row.ctx.cur?.view.cmd : null;
    if (!cmd) throw Object.assign(new Error('This step has no command to run.'), { code: 409 });
    const env = this.env();
    const r = await runCommand(cmd.id, cmd.arg, env.snap);
    row.ctx.ran = true;
    this.save(row);
    return r;
  }

  async answer(id, answer) {
    const quest = QUESTS.get(id);
    const row = this.row(id);
    if (!quest || row?.status !== 'active' || !row.ctx.cur) throw Object.assign(new Error('That quest isn’t in progress.'), { code: 409 });
    const env = this.env();
    const cur = row.ctx.cur;
    const step = quest.steps[cur.i];
    const res = await step.check(answer, cur.expected, env, row.ctx, cur.attempts);
    this.setData('shared', env.data);
    if (res.invalid) return { result: res, quest: this.view(quest, row) };

    // Explain: first submission shows the rubric and model answer.
    if (res.rubric && res.correct === undefined) {
      cur.rubric = res.rubric; cur.model = res.model; cur.draft = String(answer?.text ?? '');
      this.save(row);
      return { result: { rubric: true }, quest: this.view(quest, row) };
    }

    const out = { result: res };
    if (res.waiting) { this.save(row); return { ...out, quest: this.view(quest, row) }; }

    cur.attempts++;
    const pass = res.correct || res.prediction || res.pending || step.format === 'info';
    if (!pass) { this.save(row); return { ...out, quest: this.view(quest, row) }; }

    if (res.pending) row.ctx.later = { step: step.id, answer, expected: cur.expected, ctx: { ...row.ctx }, at: new Date().toISOString(), prompt: cur.view.prompt };
    if (res.note) this.q.addNote.run(new Date().toISOString(), quest.id, res.note.prompt, res.note.text);
    if (res.correct && step.concept && !step.predict) {
      const m = this.evidence(step.concept, step.format, cur.attempts);
      if (m) out.mastered = m;
    }
    row.step = cur.i + 1;
    delete row.ctx.cur;
    out.passed = { index: cur.i, view: cur.view, result: res };
    await this.prepare(quest, row, env);
    if (row.step >= quest.steps.length) Object.assign(out, await this.finish(quest, row));
    this.save(row);
    return { ...out, quest: this.view(quest, row) };
  }

  // ------------------------------------------------------------ review ----

  reviewStatus() {
    const now = Date.now();
    const doneToday = this.getData(`reviews:${today()}`, 0);
    const due = this.q.concepts.all().filter((r) => r.due && Date.parse(r.due) <= now && this.reviewableSteps(r.id).length);
    return { due: Math.min(due.length, Math.max(0, REVIEWS_PER_DAY - doneToday)), doneToday };
  }

  reviewableSteps(concept) {
    const done = this.doneSet();
    const out = [];
    for (const id of done) {
      const q = QUESTS.get(id);
      for (const s of q.steps) if (s.concept === concept && s.review && ['mc', 'value', 'point', 'classify'].includes(s.format)) out.push({ quest: q, step: s });
    }
    return out;
  }

  // Due concepts, interleaved so the next one is unlike the last.
  nextReview() {
    if (this.reviewStatus().due === 0) { this.review = null; return null; }
    const now = Date.now();
    const due = this.q.concepts.all().filter((r) => r.due && Date.parse(r.due) <= now).sort((a, b) => a.due.localeCompare(b.due));
    const last = this.review?.concept;
    const env = this.env();
    for (const c of [...due.filter((r) => r.id !== last), ...due.filter((r) => r.id === last)]) {
      const options = this.reviewableSteps(c.id).sort(() => Math.random() - 0.5);
      for (const { quest, step } of options) {
        let made = null;
        try { made = step.make(env, {}); } catch { /* skip */ }
        if (!made) continue;
        this.review = { concept: c.id, quest: quest.id, step: step.id, view: made.view, expected: made.expected, attempts: 0 };
        return this.reviewView();
      }
    }
    this.review = null;
    return null;
  }

  reviewView() {
    const r = this.review;
    if (!r) return null;
    const cmd = r.view.cmd ? { ...r.view.cmd, shown: describeCommand(r.view.cmd.id, r.view.cmd.arg) } : null;
    return { concept: CONCEPTS[r.concept], from: QUESTS.get(r.quest).title, step: { ...r.view, cmd }, left: this.reviewStatus().due };
  }

  async answerReview(answer) {
    const r = this.review;
    if (!r) throw Object.assign(new Error('No review in progress.'), { code: 409 });
    const step = QUESTS.get(r.quest).steps.find((s) => s.id === r.step);
    const res = await step.check(answer, r.expected, this.env(), {}, r.attempts);
    if (res.invalid) return { result: res };
    r.attempts++;
    // Only the first answer moves the box.
    if (r.attempts === 1) {
      const c = this.q.concept.get(r.concept);
      const box = res.correct ? Math.min((c?.box ?? 0) + 1, LADDER.length) : 0;
      const due = box >= LADDER.length ? null : dueIn(LADDER[box]);
      const ev = JSON.parse(c?.evidence ?? '[]');
      if (res.correct) ev.push({ format: `review-${step.format}`, day: today(), attempts: 1 });
      const mastered = c?.mastered_at ?? (res.correct && new Set(ev.map((e) => e.day)).size >= 2 ? new Date().toISOString() : null);
      this.q.saveConcept.run(r.concept, box, due, JSON.stringify(ev.slice(-30)), mastered, new Date().toISOString());
      this.setData(`reviews:${today()}`, this.getData(`reviews:${today()}`, 0) + 1);
      res.next = due ? `Next review ${box === 0 ? 'tomorrow' : `in ${LADDER[box]} days`}.` : 'This one is retired: you’ve recalled it over five weeks.';
    }
    if (res.correct || r.attempts >= 3) this.review = { ...r, done: true };
    return { result: res, done: !!this.review?.done };
  }

  // ------------------------------------------------------------ notebook ----

  notebook() {
    return {
      notes: this.q.notes.all().map((r) => ({ ...r, questTitle: QUESTS.get(r.quest)?.title ?? null })),
      recognitions: this.q.recognitions.all().map((r) => ({ ...r })),
      concepts: this.concepts(),
    };
  }
}
