import { describePort } from '../public/ports.js';

// Progression for the /netrun interface. Every point of XP comes from
// something that really happened on your network, and each award has a
// dedupe key so it can only be earned once.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS xp_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, amount INTEGER NOT NULL,
  reason TEXT NOT NULL, subject TEXT, dedupe TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS achievements (id TEXT PRIMARY KEY, unlocked_at TEXT NOT NULL);
`;

// Rank names for each level band. Level n needs 120 * n^1.7 XP in total.
const RANKS = [
  'Static', 'Packet Rat', 'Wire Scrounger', 'Port Diver', 'Signal Runner', 'Mesh Weaver',
  'Ghost Operator', 'Netwarden', 'Deep Cartographer', 'Sysop Ascendant',
];
const xpForLevel = (n) => (n <= 0 ? 0 : Math.round(120 * n ** 1.7));

export const XP = {
  device: 50, peer: 40, identify: 25, name: 15, port: 10, service: 5, sweep: 150, harden: 100,
};

// Achievements: id, name, what it takes, and a test against the snapshot.
const ACHIEVEMENTS = [
  { id: 'first-contact', name: 'First Contact', desc: 'Find 5 devices on your local network.', xp: 50,
    test: (s) => s.devices.length >= 5 },
  { id: 'crowded-room', name: 'Crowded Room', desc: 'Find 15 devices on your local network.', xp: 100,
    test: (s) => s.devices.length >= 15 },
  { id: 'two-worlds', name: 'Two Worlds', desc: 'Find a machine that is on both your LAN and your tailnet.', xp: 75,
    test: (s) => s.devices.some((d) => d.peerId && !d.self) },
  { id: 'long-way-round', name: 'The Long Way Round', desc: 'Watch a tailnet connection get relayed through a DERP city.', xp: 50,
    test: (s) => (s.tailnet?.peers ?? []).some((p) => p.ping?.path === 'derp') },
  { id: 'straight-line', name: 'Straight Line', desc: 'Every online tailnet machine connects directly at once.', xp: 100,
    test: (s) => { const on = (s.tailnet?.peers ?? []).filter((p) => p.online); return on.length >= 2 && on.every((p) => p.ping?.path === 'direct'); } },
  { id: 'paper-trail', name: 'Paper Trail', desc: 'Identify a printer.', xp: 30,
    test: (s) => s.devices.some((d) => d.type === 'printer') },
  { id: 'lights-on', name: 'Lights On', desc: 'Find a smart-home hub or device.', xp: 30,
    test: (s) => s.devices.some((d) => d.type === 'hub' || d.type === 'iot') },
  { id: 'nesting-dolls', name: 'Nesting Dolls', desc: 'Find containers running on this computer.', xp: 30,
    test: (s) => s.virtual.docker.some((n) => n.containers.length) },
  { id: 'front-door', name: 'Front Door', desc: 'Find a device serving a web interface.', xp: 40,
    test: (s) => allPorts(s).some((p) => describePort(p).web) },
  { id: 'live-wire', name: 'Live Wire', desc: 'Catch a web dev server running on your network.', xp: 60,
    test: (s) => allPorts(s).some((p) => /dev server|Vite|Storybook|Angular|Astro|Parcel|Hugo/i.test(describePort(p).what)) },
  { id: 'loose-thread', name: 'Loose Thread', desc: 'Find a risky open port.', xp: 40,
    test: (s) => allPorts(s).some((p) => describePort(p).warn) },
  { id: 'patched-up', name: 'Patched Up', desc: 'Close a risky port you found open.', xp: 150,
    test: (s, ctx) => ctx.hardened > 0 },
  { id: 'deep-dive', name: 'Deep Dive', desc: 'Explore all 65,535 ports on one device.', xp: 100,
    test: (s) => allTargets(s).some((t) => t.coverage?.phase === 'done') },
  { id: 'full-chart', name: 'Full Chart', desc: 'Explore every port on every device that is online.', xp: 500,
    test: (s) => { const t = allTargets(s).filter((x) => x.online !== false); return t.length >= 3 && t.every((x) => x.coverage?.phase === 'done'); } },
  { id: 'name-giver', name: 'Name Giver', desc: 'Give 3 devices a name of your own.', xp: 40,
    test: (s) => s.devices.filter((d) => d.name).length + (s.tailnet?.peers ?? []).filter((p) => p.name).length >= 3 },
  { id: 'nothing-unknown', name: 'Nothing Unknown', desc: 'Have no unidentified devices on the LAN.', xp: 120,
    test: (s) => s.devices.length >= 3 && s.devices.every((d) => d.type !== 'unknown') },
  { id: 'prodigal', name: 'Prodigal', desc: 'See a device come back after going quiet.', xp: 25,
    test: (s, ctx) => ctx.returned > 0 },
];

function allPorts(s) {
  return [...s.devices.flatMap((d) => d.ports ?? []), ...(s.tailnet?.peers ?? []).flatMap((p) => p.ports ?? [])];
}
function allTargets(s) {
  return [
    ...s.devices.filter((d) => d.online).map((d) => ({ id: d.self ? 'self' : `lan:${d.key}`, coverage: d.coverage, online: d.online })),
    ...(s.tailnet?.peers ?? []).filter((p) => p.online && !p.lanKey).map((p) => ({ id: `ts:${p.id}`, coverage: p.coverage, online: p.online })),
  ];
}

export class Progress {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.db.exec(SCHEMA);
    this.q = {
      award: this.db.prepare('INSERT OR IGNORE INTO xp_log (at, amount, reason, subject, dedupe) VALUES (?, ?, ?, ?, ?)'),
      total: this.db.prepare('SELECT COALESCE(SUM(amount), 0) AS xp FROM xp_log'),
      recent: this.db.prepare('SELECT id, at, amount, reason, subject FROM xp_log ORDER BY id DESC LIMIT ?'),
      unlock: this.db.prepare('INSERT OR IGNORE INTO achievements (id, unlocked_at) VALUES (?, ?)'),
      unlocked: this.db.prepare('SELECT id, unlocked_at FROM achievements'),
      eventCount: this.db.prepare('SELECT COUNT(*) AS n FROM events WHERE kind = ?'),
    };
    this.lastEval = 0;
  }

  award(dedupe, amount, reason, subject = null) {
    const r = this.q.award.run(new Date().toISOString(), amount, reason, subject, dedupe);
    return r.changes > 0;
  }

  // Look at the current state of the network and pay out anything earned.
  // Safe to call often: every award is idempotent.
  evaluate(s) {
    if (Date.now() - this.lastEval < 4000) return;
    this.lastEval = Date.now();
    this.store.transaction(() => {
      for (const d of s.devices) {
        if (d.self) continue;
        this.award(`device:${d.key}`, XP.device, `Discovered ${d.label}`, d.key);
        if (d.type !== 'unknown') this.award(`identify:${d.key}`, XP.identify, `Identified ${d.label} as ${d.type}`, d.key);
        if (d.name) this.award(`name:${d.key}`, XP.name, `Named ${d.label}`, d.key);
        this.portAwards(d.key, d.label, d);
      }
      for (const p of s.tailnet?.peers ?? []) {
        this.award(`peer:${p.id}`, XP.peer, `Linked tailnet node ${p.label}`, `ts:${p.id}`);
        if (p.name) this.award(`name:ts:${p.id}`, XP.name, `Named ${p.label}`, `ts:${p.id}`);
        if (!p.lanKey) this.portAwards(`ts:${p.id}`, p.label, p);
      }
      const ctx = {
        hardened: this.q.eventCount.get('hardened').n,
        returned: this.q.eventCount.get('back').n,
      };
      const have = new Set(this.q.unlocked.all().map((r) => r.id));
      for (const a of ACHIEVEMENTS) {
        if (have.has(a.id)) continue;
        let ok = false;
        try { ok = a.test(s, ctx); } catch {}
        if (!ok) continue;
        this.q.unlock.run(a.id, new Date().toISOString());
        this.award(`ach:${a.id}`, a.xp, `Achievement: ${a.name}`);
        this.store.log('achievement', null, `Achievement unlocked: ${a.name}`);
      }
    });
  }

  portAwards(subject, label, t) {
    for (const p of t.ports ?? []) {
      this.award(`port:${subject}:${p.port}`, XP.port, `Mapped port ${p.port} on ${label}`, subject);
      if (p.service && !p.guessed) this.award(`svc:${subject}:${p.port}`, XP.service, `Identified ${p.service} on ${label}:${p.port}`, subject);
    }
    for (const p of t.closedPorts ?? []) {
      if (!describePort(p).warn) continue;
      const fresh = this.award(`harden:${subject}:${p.port}:${p.closedAt}`, XP.harden, `Closed risky port ${p.port} on ${label}`, subject);
      if (fresh) this.store.log('hardened', subject, `Risky port ${p.port} closed on ${label}`);
    }
    if (t.coverage?.phase === 'done' && t.coverage.sweptAt) {
      this.award(`sweep:${subject}:${t.coverage.sweptAt.slice(0, 10)}`, XP.sweep, `Explored every port on ${label}`, subject);
    }
  }

  // Objectives: things worth doing next, computed fresh each time.
  objectives(s) {
    const out = [];
    const unknown = s.devices.filter((d) => d.type === 'unknown' && d.online);
    if (unknown.length) out.push({ id: 'identify', text: `Identify ${unknown.length} unknown device${unknown.length === 1 ? '' : 's'}`, hint: 'Scan their ports or give them a name.', targets: unknown.map((d) => `lan:${d.key}`), xp: XP.identify * unknown.length });
    const risky = [];
    for (const d of s.devices) for (const p of d.ports ?? []) if (describePort(p).warn) risky.push({ id: d.self ? 'self' : `lan:${d.key}`, label: d.label, port: p.port });
    for (const p of s.tailnet?.peers ?? []) if (!p.lanKey) for (const q of p.ports ?? []) if (describePort(q).warn) risky.push({ id: `ts:${p.id}`, label: p.label, port: q.port });
    if (risky.length) out.push({ id: 'harden', text: `Close ${risky.length} risky port${risky.length === 1 ? '' : 's'}`, hint: `${risky.slice(0, 2).map((r) => `${describePort({ port: r.port }).what} on ${r.label}, port ${r.port}`).join('; ')}${risky.length > 2 ? `; and ${risky.length - 2} more` : ''}.`, targets: risky.map((r) => r.id), xp: XP.harden * risky.length });
    const generic = s.devices.filter((d) => !d.name && !d.self && /(device|^\d+\.\d+)/i.test(d.label) && d.online);
    if (generic.length) out.push({ id: 'name', text: `Name ${generic.length} anonymous device${generic.length === 1 ? '' : 's'}`, hint: 'Pick one and give it a callsign.', targets: generic.map((d) => `lan:${d.key}`), xp: XP.name * generic.length });
    const targets = allTargets(s);
    const unexplored = targets.filter((t) => t.coverage?.phase !== 'done');
    const left = unexplored.length;
    if (left) out.push({ id: 'chart', text: `Finish exploring ${left} device${left === 1 ? '' : 's'}`, hint: 'The crawler is working through every port in the background.', targets: unexplored.map((t) => t.id), xp: XP.sweep * left });
    return out;
  }

  summary(s) {
    const xp = this.q.total.get().xp;
    let level = 0;
    while (xpForLevel(level + 1) <= xp) level++;
    const unlocked = new Map(this.q.unlocked.all().map((r) => [r.id, r.unlocked_at]));
    return {
      xp,
      level,
      rank: RANKS[Math.min(level, RANKS.length - 1)],
      levelXp: xpForLevel(level),
      nextXp: xpForLevel(level + 1),
      achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, name: a.name, desc: a.desc, xp: a.xp, unlockedAt: unlocked.get(a.id) ?? null })),
      recent: this.q.recent.all(12).map((r) => ({ ...r })),
      objectives: this.objectives(s),
    };
  }
}
