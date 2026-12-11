import { DatabaseSync } from 'node:sqlite';
import { readFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Everything Roundtrip remembers lives in one SQLite file (data/roundtrip.db):
// devices and the names you gave them, tailnet peers, settings, the change
// log, and every port ever found open with when it opened and closed.
//
// Devices, peers and settings are small, so they're also kept in memory as
// plain objects; the scanner mutates those and calls save() to persist.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS devices (
  key TEXT PRIMARY KEY, mac TEXT, ip TEXT, name TEXT, self INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT, last_seen TEXT, away INTEGER NOT NULL DEFAULT 0,
  mdns_host TEXT, mdns_name TEXT, dns_name TEXT, services TEXT
);
CREATE TABLE IF NOT EXISTS peers (
  id TEXT PRIMARY KEY, name TEXT, first_seen TEXT, lan_mac TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT, text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_by_subject ON events (subject, id);

-- One row per port that has ever been seen open on a target.
-- target is "device:<key>" or "peer:<tailscale node id>".
CREATE TABLE IF NOT EXISTS ports (
  target TEXT NOT NULL, port INTEGER NOT NULL, proto TEXT NOT NULL DEFAULT 'tcp',
  state TEXT NOT NULL,                -- 'open' or 'closed'
  service TEXT, product TEXT, extra TEXT, tls INTEGER, guessed INTEGER,
  first_seen TEXT, last_open TEXT, last_checked TEXT, closed_at TEXT,
  PRIMARY KEY (target, proto, port)
);

-- How far the background crawler has got with each target.
CREATE TABLE IF NOT EXISTS coverage (
  target TEXT PRIMARY KEY,
  phase TEXT NOT NULL,                -- common, top1000, sweep, done
  chunk INTEGER NOT NULL DEFAULT 0,   -- next sweep chunk
  started_at TEXT, swept_at TEXT, checked_at TEXT, last_work TEXT
);
`;

const KEEP_EVENTS = 5000;

export class Store {
  constructor(dir) {
    mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(join(dir, 'roundtrip.db'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
    this.q = this.prepare();
    this.load();
    this.importLegacy(join(dir, 'state.json'));
    this.timer = null;
  }

  prepare() {
    const p = (sql) => this.db.prepare(sql);
    return {
      upsertDevice: p(`INSERT INTO devices (key, mac, ip, name, self, first_seen, last_seen, away, mdns_host, mdns_name, dns_name, services)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (key) DO UPDATE SET mac = excluded.mac, ip = excluded.ip, name = excluded.name, self = excluded.self,
          first_seen = excluded.first_seen, last_seen = excluded.last_seen, away = excluded.away, mdns_host = excluded.mdns_host,
          mdns_name = excluded.mdns_name, dns_name = excluded.dns_name, services = excluded.services`),
      deleteDevice: p('DELETE FROM devices WHERE key = ?'),
      upsertPeer: p(`INSERT INTO peers (id, name, first_seen, lan_mac) VALUES (?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, first_seen = excluded.first_seen, lan_mac = excluded.lan_mac`),
      upsertSetting: p('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
      deleteSetting: p('DELETE FROM settings WHERE key = ?'),
      insertEvent: p('INSERT INTO events (at, kind, subject, text) VALUES (?, ?, ?, ?)'),
      pruneEvents: p('DELETE FROM events WHERE id <= (SELECT MAX(id) FROM events) - ?'),
      recentEvents: p('SELECT at, kind, subject, text FROM events ORDER BY id DESC LIMIT ?'),
      subjectEvents: p('SELECT at, kind, subject, text FROM events WHERE subject = ? ORDER BY id DESC LIMIT ?'),
      openPorts: p("SELECT * FROM ports WHERE target = ? AND state = 'open' ORDER BY port"),
      closedSince: p("SELECT * FROM ports WHERE target = ? AND state = 'closed' AND closed_at > ? ORDER BY closed_at DESC"),
      getPort: p('SELECT * FROM ports WHERE target = ? AND proto = ? AND port = ?'),
      openPort: p(`INSERT INTO ports (target, port, proto, state, first_seen, last_open, last_checked)
        VALUES (?, ?, ?, 'open', ?, ?, ?)
        ON CONFLICT (target, proto, port) DO UPDATE SET
          first_seen = CASE WHEN ports.state = 'open' THEN ports.first_seen ELSE excluded.first_seen END,
          state = 'open', last_open = excluded.last_open, last_checked = excluded.last_checked, closed_at = NULL`),
      closePort: p("UPDATE ports SET state = 'closed', closed_at = ?, last_checked = ? WHERE target = ? AND proto = ? AND port = ?"),
      setService: p('UPDATE ports SET service = ?, product = ?, extra = ?, tls = ?, guessed = ? WHERE target = ? AND proto = ? AND port = ?'),
      deletePorts: p('DELETE FROM ports WHERE target = ?'),
      getCoverage: p('SELECT * FROM coverage WHERE target = ?'),
      setCoverage: p(`INSERT INTO coverage (target, phase, chunk, started_at, swept_at, checked_at, last_work) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (target) DO UPDATE SET phase = excluded.phase, chunk = excluded.chunk, started_at = excluded.started_at,
          swept_at = excluded.swept_at, checked_at = excluded.checked_at, last_work = excluded.last_work`),
      deleteCoverage: p('DELETE FROM coverage WHERE target = ?'),
    };
  }

  load() {
    this.devices = {};
    for (const r of this.db.prepare('SELECT * FROM devices').all()) {
      this.devices[r.key] = clean({
        key: r.key, mac: r.mac, ip: r.ip, name: r.name, self: !!r.self || undefined,
        firstSeen: r.first_seen, lastSeen: r.last_seen, away: !!r.away,
        mdnsHost: r.mdns_host, mdnsName: r.mdns_name, dnsName: r.dns_name,
        services: r.services ? JSON.parse(r.services) : undefined,
      });
    }
    this.peers = {};
    for (const r of this.db.prepare('SELECT * FROM peers').all()) {
      this.peers[r.id] = clean({ name: r.name, firstSeen: r.first_seen, lanMac: r.lan_mac });
    }
    this.settings = {};
    for (const r of this.db.prepare('SELECT * FROM settings').all()) this.settings[r.key] = JSON.parse(r.value);
    this.events = this.q.recentEvents.all(300).map((r) => ({ ...r }));
  }

  // One-time import of the JSON file earlier versions used.
  importLegacy(path) {
    if (!existsSync(path)) return;
    let old;
    try { old = JSON.parse(readFileSync(path, 'utf8')); } catch { return; }
    this.transaction(() => {
      Object.assign(this.devices, old.devices ?? {});
      for (const [id, p] of Object.entries(old.peers ?? {})) this.peers[id] = { ...p, ...this.peers[id] };
      Object.assign(this.settings, old.settings ?? {});
      for (const e of [...(old.events ?? [])].reverse()) this.q.insertEvent.run(e.at, e.kind, e.subject ?? null, e.text);
      for (const d of Object.values(old.devices ?? {})) {
        if (!d.ports || !d.portsScannedAt) continue;
        const target = `device:${d.key}`;
        for (const p of d.ports) {
          this.q.openPort.run(target, p.port, p.proto ?? 'tcp', d.portsScannedAt, d.portsScannedAt, d.portsScannedAt);
          this.q.setService.run(p.service ?? null, p.product ?? null, p.extra ?? null, p.tls ? 1 : 0, p.guessed ? 1 : 0, target, p.proto ?? 'tcp', p.port);
        }
        delete d.ports;
        delete d.portsScannedAt;
        delete d.portsDepth;
      }
    });
    this.flush();
    this.events = this.q.recentEvents.all(300).map((r) => ({ ...r }));
    renameSync(path, `${path}.imported`);
    console.log('Imported data/state.json into data/roundtrip.db');
  }

  transaction(fn) {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ------------------------------------------------------------ events ----

  log(kind, subject, text) {
    const at = new Date().toISOString();
    this.q.insertEvent.run(at, kind, subject ?? null, text);
    this.events.unshift({ at, kind, subject: subject ?? null, text });
    if (this.events.length > 300) this.events.length = 300;
    if (Math.random() < 0.02) this.q.pruneEvents.run(KEEP_EVENTS);
  }

  eventsFor(subject, limit = 20) {
    return this.q.subjectEvents.all(subject, limit).map((r) => ({ ...r }));
  }

  // ------------------------------------------------------ devices etc. ----

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 500);
  }

  flush() {
    clearTimeout(this.timer);
    this.transaction(() => {
      for (const d of Object.values(this.devices)) {
        this.q.upsertDevice.run(d.key, d.mac ?? null, d.ip ?? null, d.name ?? null, d.self ? 1 : 0,
          d.firstSeen ?? null, d.lastSeen ?? null, d.away ? 1 : 0, d.mdnsHost ?? null, d.mdnsName ?? null,
          d.dnsName ?? null, d.services ? JSON.stringify(d.services) : null);
      }
      for (const [id, p] of Object.entries(this.peers)) {
        this.q.upsertPeer.run(id, p.name ?? null, p.firstSeen ?? null, p.lanMac ?? null);
      }
      for (const [k, v] of Object.entries(this.settings)) this.q.upsertSetting.run(k, JSON.stringify(v));
    });
  }

  deleteSetting(key) {
    delete this.settings[key];
    this.q.deleteSetting.run(key);
  }

  forgetDevice(key) {
    delete this.devices[key];
    this.transaction(() => {
      this.q.deleteDevice.run(key);
      this.q.deletePorts.run(`device:${key}`);
      this.q.deleteCoverage.run(`device:${key}`);
    });
  }

  // ------------------------------------------------------------- ports ----

  openPorts(target) {
    return this.q.openPorts.all(target).map(portRow);
  }

  closedSince(target, sinceIso) {
    return this.q.closedSince.all(target, sinceIso).map(portRow);
  }

  // Record that `checked` ports were probed and `open` were found open.
  // Returns which ports newly opened and which closed since last time.
  recordPortScan(target, checked, open, at = new Date().toISOString()) {
    const before = new Map(this.q.openPorts.all(target).map((r) => [r.port, r]));
    const openSet = new Set(open.map((p) => p.port));
    const opened = [];
    const closed = [];
    this.transaction(() => {
      for (const p of open) {
        if (!before.has(p.port)) opened.push(p);
        this.q.openPort.run(target, p.port, p.proto ?? 'tcp', at, at, at);
        if (p.service || p.product) this.setServiceRow(target, p);
      }
      const checkedSet = checked === 'all' ? { has: () => true } : checked instanceof Set ? checked : new Set(checked);
      for (const [port, row] of before) {
        if (checkedSet.has(port) && !openSet.has(port)) {
          this.q.closePort.run(at, at, target, row.proto, port);
          closed.push(portRow(row));
        }
      }
    });
    return { opened, closed };
  }

  setServices(target, ports) {
    this.transaction(() => { for (const p of ports) this.setServiceRow(target, p); });
  }

  setServiceRow(target, p) {
    this.q.setService.run(p.service ?? null, p.product ?? null, p.extra ?? null, p.tls ? 1 : 0, p.guessed ? 1 : 0, target, p.proto ?? 'tcp', p.port);
  }

  coverage(target) {
    const r = this.q.getCoverage.get(target);
    return r ? { ...r } : null;
  }

  setCoverage(target, c) {
    this.q.setCoverage.run(target, c.phase, c.chunk ?? 0, c.started_at ?? null, c.swept_at ?? null, c.checked_at ?? null, c.last_work ?? null);
  }
}

function portRow(r) {
  return {
    port: r.port, proto: r.proto, service: r.service, product: r.product, extra: r.extra,
    tls: !!r.tls, guessed: !!r.guessed, firstSeen: r.first_seen, lastOpen: r.last_open,
    lastChecked: r.last_checked, closedAt: r.closed_at,
  };
}

function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined) delete o[k];
  return o;
}
