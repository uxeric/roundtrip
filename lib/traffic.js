import { readFile } from 'node:fs/promises';
import { run, runJSON } from './run.js';
import { hostOf, inCidr } from './ip.js';

// Measures real traffic between this computer and everything on the map,
// without root:
//
//   tailnet peers   tailscale's own per-peer byte counters (all protocols)
//   LAN devices     this computer's TCP sockets, from `ss -ti` (bytes_acked,
//                   bytes_received); UDP to LAN devices isn't counted
//   containers      the same TCP counters, matched on container addresses
//   the router      the LAN interface's total minus what went to LAN devices
//                   and direct tailnet links: everything else left your
//                   network through the router
//
// It only sees traffic to and from this computer, never traffic between two
// other devices. Rates are bytes per second, averaged over the sample.

function parseSs(text) {
  const sockets = new Map();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i];
    if (!head || /^\s/.test(head)) continue;
    const info = lines[i + 1] ?? '';
    const cols = head.trim().split(/\s+/);
    if (cols.length < 4) continue;
    const [, , local, peer] = cols;
    const sent = Number(info.match(/bytes_acked:(\d+)/)?.[1] ?? info.match(/bytes_sent:(\d+)/)?.[1] ?? 0);
    const recv = Number(info.match(/bytes_received:(\d+)/)?.[1] ?? 0);
    let host = hostOf(peer).replace(/%.*$/, '').replace(/^::ffff:/, '');
    sockets.set(`${local}>${peer}`, { host, sent, recv });
  }
  return sockets;
}

function parseDev(text) {
  const out = {};
  for (const line of text.split('\n').slice(2)) {
    const m = line.match(/^\s*([^:]+):\s*(.*)$/);
    if (!m) continue;
    const f = m[2].trim().split(/\s+/).map(Number);
    out[m[1]] = { rx: f[0], tx: f[8] };
  }
  return out;
}

const delta = (now, before) => (before == null || now < before ? 0 : now - before);

export class Traffic {
  constructor(scanner) {
    this.scanner = scanner;
    this.prev = null;
    this.latest = null;
  }

  async sample() {
    const t = Date.now();
    const [ss, ts, dev] = await Promise.all([
      run('ss', ['-tinH', 'state', 'established'], { timeout: 5000 }),
      runJSON('tailscale', ['status', '--json'], { timeout: 5000 }),
      readFile('/proc/net/dev', 'utf8').catch(() => ''),
    ]);
    const lanIf = this.scanner.ifaces?.lan;
    const cur = {
      t,
      sockets: ss.ok ? parseSs(ss.stdout) : new Map(),
      peers: Object.fromEntries(Object.values(ts?.Peer ?? {}).map((p) => [p.ID, { rx: p.RxBytes ?? 0, tx: p.TxBytes ?? 0, ips: p.TailscaleIPs ?? [] }])),
      iface: lanIf ? parseDev(dev)[lanIf.name] ?? null : null,
    };
    const prev = this.prev;
    this.prev = cur;
    if (!prev) return null;
    const dt = (t - prev.t) / 1000;
    if (dt <= 0) return null;

    // Who each address belongs to.
    const owner = new Map();
    for (const d of Object.values(this.scanner.store.devices)) if (d.ip && !d.self) owner.set(d.ip, `dev:${d.key}`);
    for (const [id, p] of Object.entries(cur.peers)) for (const ip of p.ips) owner.set(ip, `ts:${id}`);
    for (const n of this.scanner.virtual?.networks ?? []) for (const c of n.containers) if (c.ip) owner.set(c.ip, `ctr:${c.name}`);

    const links = {};
    const add = (subject, up, down) => {
      const l = (links[subject] ??= { up: 0, down: 0 });
      l.up += up;
      l.down += down;
    };

    // TCP sockets. A socket that wasn't there last time was opened since,
    // so all of its bytes fall inside this sample.
    const tcpToPeer = {};
    for (const [key, s] of cur.sockets) {
      const subject = owner.get(s.host);
      if (!subject) continue;
      const p = prev.sockets.get(key);
      const up = p ? delta(s.sent, p.sent) : s.sent;
      const down = p ? delta(s.recv, p.recv) : s.recv;
      if (subject.startsWith('ts:')) {
        const x = (tcpToPeer[subject] ??= { up: 0, down: 0 });
        x.up += up; x.down += down;
      } else add(subject, up, down);
    }

    // Tailnet peers: tailscale's counters include TCP, so take whichever is
    // larger rather than adding them.
    const pings = this.scanner.ts.pings ?? {};
    let lanDirect = 0;
    for (const [id, p] of Object.entries(cur.peers)) {
      const b = prev.peers[id];
      const tcp = tcpToPeer[`ts:${id}`] ?? { up: 0, down: 0 };
      const up = Math.max(b ? delta(p.tx, b.tx) : 0, tcp.up);
      const down = Math.max(b ? delta(p.rx, b.rx) : 0, tcp.down);
      if (!up && !down) continue;
      add(`ts:${id}`, up, down);
      const via = pings[id]?.path === 'direct' ? hostOf(pings[id].via ?? '') : null;
      if (via && lanIf?.cidr && inCidr(via, lanIf.cidr)) lanDirect += up + down;
    }

    // The router carries whatever left the LAN interface and wasn't for a
    // LAN device or a direct tailnet link on the LAN.
    const gw = this.scanner.ifaces?.gateway;
    const gwSubject = gw ? owner.get(gw) : null;
    let total = null;
    if (cur.iface && prev.iface) {
      const up = delta(cur.iface.tx, prev.iface.tx), down = delta(cur.iface.rx, prev.iface.rx);
      total = { up: Math.round(up / dt), down: Math.round(down / dt) };
      let lanUp = 0, lanDown = 0;
      for (const [subject, l] of Object.entries(links)) if (subject.startsWith('dev:')) { lanUp += l.up; lanDown += l.down; }
      const share = lanDirect / 2;
      if (gwSubject) add(gwSubject, Math.max(0, up - lanUp - share), Math.max(0, down - lanDown - share));
    }

    for (const l of Object.values(links)) { l.up = Math.round(l.up / dt); l.down = Math.round(l.down / dt); }
    for (const [k, l] of Object.entries(links)) if (!l.up && !l.down) delete links[k];
    this.latest = { at: new Date(t).toISOString(), interval: dt, links, total, router: gwSubject };
    return this.latest;
  }
}
