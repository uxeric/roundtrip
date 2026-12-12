import { EventEmitter } from 'node:events';
import { hostname as osHostname } from 'node:os';
import * as c from './collect.js';
import { vendorOf } from './oui.js';
import { classify } from './classify.js';
import { inCidr, isRandomMac, ipToInt } from './ip.js';
import { mapLimit } from './run.js';
import { homeFromTimezone } from './tz.js';
import { Crawler } from './crawler.js';
import { Progress } from './progress.js';
import { COMMON, portSpec } from './portsets.js';

const LAN_EVERY = 60_000;
const TS_EVERY = 15_000;
const TS_PING_EVERY = 60_000;
const NETCHECK_EVERY = 10 * 60_000;
const AWAY_AFTER = 5 * 60_000; // a device that's been silent this long counts as gone

const now = () => new Date().toISOString();
const age = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);

function friendly(mdnsName) {
  // "HP OfficeJet Pro 8130e series [4F0A97]" -> "HP OfficeJet Pro 8130e series"
  return mdnsName?.replace(/\s*\[[0-9A-F]+\]\s*$/i, '').replace(/\s+-\s+[0-9A-F]{6}$/i, '').trim() || null;
}

export class Scanner extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.ifaces = null;
    this.lan = { at: null, running: false, mdns: new Map(), rdns: new Map(), rtt: new Map(), sweepAvailable: true };
    this.ts = { at: null, status: null, pings: {}, pingAt: 0, netcheck: null, netcheckAt: 0, derp: [] };
    this.virtual = null;
    this.portJobs = new Map();
    this.crawler = new Crawler(this, store);
    this.progress = new Progress(store);
  }

  start() {
    this.scanLan();
    this.scanTailscale();
    this.crawler.start();
    setInterval(() => this.scanLan(), LAN_EVERY);
    setInterval(() => this.scanTailscale(), TS_EVERY);
  }

  changed() {
    this.emit('change', this.snapshot());
  }

  // ---------------------------------------------------------------- LAN ----

  async scanLan() {
    if (this.lan.running) return;
    this.lan.running = true;
    this.changed();
    try {
      this.ifaces = await c.interfaces();
      const lanIf = this.ifaces.lan;
      if (!lanIf?.cidr) return;

      const [sw, mdns, virtual] = await Promise.all([
        c.sweep(lanIf.cidr),
        c.mdns(),
        c.docker(),
      ]);
      this.lan.sweepAvailable = sw.available;
      const neigh = (await c.neighbors(lanIf.name)).filter((n) => inCidr(n.ip, lanIf.cidr));
      this.lan.neigh6 = await c.neighbors6(lanIf.name);
      this.lan.mdns = mdns;

      const stamp = now();
      const devices = this.store.devices;
      const seenNow = new Set();

      const touch = (key, patch) => {
        const known = devices[key];
        if (!known) {
          devices[key] = { key, firstSeen: stamp, ...patch, lastSeen: stamp };
          this.pendingNew = (this.pendingNew ?? []).concat(key);
        } else {
          if (age(known.lastSeen) > AWAY_AFTER) this.pendingBack = (this.pendingBack ?? []).concat(key);
          Object.assign(known, patch, { lastSeen: stamp });
        }
        seenNow.add(key);
      };

      // This machine never appears in its own neighbor table.
      touch(lanIf.mac, { mac: lanIf.mac, ip: lanIf.ip, self: true });

      for (const n of neigh) {
        if (n.present || sw.up.has(n.ip)) touch(n.mac, { mac: n.mac, ip: n.ip });
      }
      // nmap saw it but the kernel didn't keep a MAC (rare): key by IP.
      for (const ip of sw.up) {
        if (ip === lanIf.ip || neigh.some((n) => n.ip === ip)) continue;
        touch(`ip:${ip}`, { mac: null, ip });
      }

      const present = [...seenNow].map((k) => devices[k]).filter((d) => !d.self);
      const unnamed = present.filter((d) => !mdns.has(d.ip)).map((d) => d.ip);
      const rdns = await c.reverseDns(unnamed);
      for (const [ip, name] of rdns) this.lan.rdns.set(ip, name);

      // Round trips for everything on the LAN and every container.
      const containerIps = (virtual?.networks ?? []).flatMap((n) => n.containers.map((x) => x.ip)).filter(Boolean);
      const targets = [...present.map((d) => d.ip), ...containerIps];
      const rtts = await mapLimit(targets, 24, (ip) => c.ping(ip));
      this.lan.rtt = new Map(targets.map((ip, i) => [ip, rtts[i]]));
      this.virtual = virtual;

      for (const d of present) {
        const m = mdns.get(d.ip);
        if (m) {
          d.mdnsHost = m.hostname;
          d.mdnsName = friendly(m.names[0]);
          d.services = m.services.map((s) => ({ type: s.type, port: s.port }));
        }
        if (this.lan.rdns.has(d.ip)) d.dnsName = this.lan.rdns.get(d.ip);
      }

      const fresh = this.pendingNew ?? [];
      if (fresh.length && fresh.length === Object.keys(devices).length) {
        this.store.log('first', null, `First scan found ${fresh.length} devices on ${lanIf.cidr}`);
      } else {
        for (const key of fresh) {
          const d = devices[key];
          this.store.log('new', key, `${this.labelFor(d)} joined at ${d.ip}`);
        }
      }
      for (const key of this.pendingBack ?? []) {
        const d = devices[key];
        this.store.log('back', key, `${this.labelFor(d)} came back at ${d.ip}`);
      }
      this.pendingNew = this.pendingBack = null;

      for (const d of Object.values(devices)) {
        const away = age(d.lastSeen) > AWAY_AFTER;
        if (away && !d.away) this.store.log('left', d.key, `${this.labelFor(d)} went quiet`);
        d.away = away;
      }

      this.lan.at = stamp;
      this.store.save();
    } catch (err) {
      console.error('LAN scan failed:', err);
    } finally {
      this.lan.running = false;
      this.changed();
    }
  }

  // ---------------------------------------------------------- Tailscale ----

  async scanTailscale() {
    try {
      const status = await c.tailscaleStatus();
      const prev = this.ts.status;
      this.ts.status = status;
      if (!status) return;

      if (!this.ts.derp.length) this.ts.derp = await c.derpMap();

      if (Date.now() - this.ts.netcheckAt > NETCHECK_EVERY) {
        this.ts.netcheckAt = Date.now();
        c.netcheck().then((n) => { if (n) { this.ts.netcheck = n; this.changed(); } });
      }

      const stamp = now();
      for (const p of status.peers) {
        const known = this.store.peers[p.id];
        if (!known) this.store.peers[p.id] = { firstSeen: stamp };
        const before = prev?.peers.find((x) => x.id === p.id);
        if (before && before.online !== p.online) {
          this.store.log(p.online ? 'online' : 'offline', `ts:${p.id}`,
            `${this.peerLabel(p)} ${p.online ? 'came online' : 'went offline'} on the tailnet`);
        }
      }

      if (Date.now() - this.ts.pingAt > TS_PING_EVERY) {
        this.ts.pingAt = Date.now();
        const online = status.peers.filter((p) => p.online);
        const results = await mapLimit(online, 8, (p) => c.tailscalePing(p.ips[0]));
        online.forEach((p, i) => {
          const r = results[i];
          const before = this.ts.pings[p.id];
          if (r && before?.path && before.path !== r.path) {
            this.store.log('path', `ts:${p.id}`, r.path === 'direct'
              ? `${this.peerLabel(p)} now connects directly`
              : `${this.peerLabel(p)} is now relayed through ${r.via}`);
          }
          this.ts.pings[p.id] = r ? { ...r, at: stamp } : { failed: true, at: stamp };
        });
      }
      this.learnLanLinks(status);
      this.ts.at = stamp;
      this.store.save();
    } catch (err) {
      console.error('Tailscale scan failed:', err);
    } finally {
      this.changed();
    }
  }

  // Tailscale only reports a peer's endpoint while the connection is active,
  // so once we've seen a peer talking from a LAN address, remember which
  // device (by MAC) it runs on.
  learnLanLinks(status) {
    const lanIf = this.ifaces?.lan;
    if (!lanIf) return;
    for (const p of status.peers) {
      const hosts = [p.endpointHost];
      const ping = this.ts.pings[p.id];
      if (ping?.path === 'direct') hosts.push(ping.via.replace(/:\d+$/, ''));
      for (const h of hosts) {
        let dev = null;
        if (inCidr(h, lanIf.cidr)) dev = Object.values(this.store.devices).find((d) => d.ip === h && d.mac);
        else if (this.lan.neigh6?.has(h)) dev = this.store.devices[this.lan.neigh6.get(h)];
        if (dev) {
          const rec = (this.store.peers[p.id] ??= {});
          if (rec.lanMac !== dev.mac) { rec.lanMac = dev.mac; this.store.save(); }
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------ actions ----

  // Everything that can be port-scanned right now: online LAN devices
  // (including this computer) and online tailnet machines that aren't
  // already covered as a LAN device.
  portTargets() {
    const lanIf = this.ifaces?.lan;
    const out = [];
    const linkedPeers = new Set();
    for (const d of Object.values(this.store.devices)) {
      if (d.away || !d.ip || (lanIf && !inCidr(d.ip, lanIf.cidr))) continue;
      const peer = this.peerForDevice(d);
      if (peer) linkedPeers.add(peer.id);
      out.push({ target: `device:${d.key}`, jobKey: `device:${d.key}`, kind: 'device', key: d.key, ip: d.ip, label: this.labelFor(d), subject: d.key });
    }
    for (const p of this.ts.status?.peers ?? []) {
      if (!p.online || linkedPeers.has(p.id) || !p.ips[0]) continue;
      out.push({ target: `peer:${p.id}`, jobKey: `peer:${p.id}`, kind: 'peer', key: p.id, ip: p.ips[0], label: this.peerLabel(p), subject: `ts:${p.id}` });
    }
    return out;
  }

  // A scan you asked for. "quick" checks the common + web-dev ports, "full"
  // checks all 65,535. Both identify services and feed the same port history
  // the background crawler uses.
  async scanPorts(kind, key, depth = 'quick') {
    const t = this.portTargets().find((x) => x.jobKey === `${kind}:${key}`);
    if (!t || this.portJobs.has(t.jobKey)) return false;
    const full = depth === 'full';
    let lastEmit = 0;
    const job = { depth, progress: null };
    const scan = c.portScan(t.ip, {
      ports: full ? 'all' : portSpec(COMMON),
      minRate: full ? 800 : 300,
      services: true,
      timeout: full ? 20 * 60_000 : 4 * 60_000,
      onProgress: (p) => {
        job.progress = p;
        if (Date.now() - lastEmit > 1500) { lastEmit = Date.now(); this.changed(); }
      },
    });
    job.cancel = scan.cancel;
    this.portJobs.set(t.jobKey, job);
    this.changed();
    try {
      const r = await scan.done;
      if (!r.ports) return false;
      const at = now();
      const cov = this.crawler.coverageOf(t.target);
      const seenBefore = !!cov.checked_at;
      const { opened, closed } = this.store.recordPortScan(t.target, full ? 'all' : COMMON, r.ports, at);
      if (full) Object.assign(cov, { phase: 'done', chunk: 0, swept_at: at, checked_at: at, started_at: cov.started_at ?? at });
      else Object.assign(cov, { checked_at: at, ...(cov.phase === 'common' ? { phase: 'top1000', started_at: at } : {}) });
      cov.last_work = at;
      this.store.setCoverage(t.target, cov);
      const n = r.ports.length;
      this.store.log('ports', t.subject, `${full ? 'Scanned all ports on' : 'Scanned common ports on'} ${t.label}: ${n} open`);
      if (seenBefore) for (const p of opened) this.store.log('port-open', t.subject, `Port ${p.port} opened on ${t.label}`);
      for (const p of closed) this.store.log('port-closed', t.subject, `Port ${p.port} closed on ${t.label}`);
    } finally {
      this.portJobs.delete(t.jobKey);
      this.changed();
    }
    return true;
  }

  cancelPorts(kind, key) {
    this.portJobs.get(`${kind}:${key}`)?.cancel?.();
  }

  // Stop any nmap still running, e.g. when the server shuts down.
  stopAllScans() {
    for (const job of this.portJobs.values()) job.cancel?.();
    this.crawler.current?.cancel?.();
  }

  portInfo(kind, key) {
    const target = `${kind}:${key}`;
    const job = this.portJobs.get(target);
    // "New" means we watched it open, not just that we found it while exploring.
    const dayAgo = Date.now() - 24 * 3600_000;
    const justOpened = new Set(this.store.eventsFor(kind === 'peer' ? `ts:${key}` : key, 50)
      .filter((e) => e.kind === 'port-open' && Date.parse(e.at) > dayAgo)
      .map((e) => Number(e.text.match(/^Port (\d+)/)?.[1])));
    return {
      ports: this.store.openPorts(target).map((p) => ({ ...p, justOpened: justOpened.has(p.port) })),
      closedPorts: this.store.closedSince(target, new Date(Date.now() - 24 * 3600_000).toISOString()),
      coverage: this.crawler.infoFor(target),
      portScan: job ? { depth: job.depth, progress: job.progress } : null,
    };
  }

  rename(kind, key, name) {
    const target = kind === 'peer' ? (this.store.peers[key] ??= {}) : this.store.devices[key];
    if (!target) return false;
    const clean = String(name ?? '').trim().slice(0, 60);
    if (clean) target.name = clean; else delete target.name;
    this.store.save();
    this.changed();
    return true;
  }

  forget(key) {
    const d = this.store.devices[key];
    if (!d || !d.away) return false;
    this.store.forgetDevice(key);
    this.changed();
    return true;
  }

  setHome(home) {
    if (home && Number.isFinite(home.lat) && Number.isFinite(home.lon)) {
      this.store.settings.home = { lat: home.lat, lon: home.lon, label: String(home.label ?? 'Custom').slice(0, 40) };
    } else {
      this.store.deleteSetting('home');
    }
    this.store.save();
    this.changed();
  }

  // ----------------------------------------------------------- snapshot ----

  labelFor(d) {
    if (d.name) return d.name;
    if (d.self) return osHostname();
    const ts = this.peerForDevice(d);
    if (ts) return ts.hostName;
    if (d.mdnsName) return d.mdnsName;
    const host = d.mdnsHost ?? d.dnsName;
    if (host && host !== '_gateway') return host.replace(/\.(local|lan|home|localdomain)$/, '');
    if (d.ip === this.ifaces?.gateway) return 'Router';
    const vendor = vendorOf(d.mac);
    if (vendor) return `${vendor.split(/[\s,]/)[0]} device`;
    if (isRandomMac(d.mac)) return 'Private device';
    return d.ip;
  }

  peerLabel(p) {
    return this.store.peers[p.id]?.name ?? p.hostName;
  }

  peerForDevice(d) {
    const s = this.ts.status;
    if (!s) return null;
    if (d.self) return s.self;
    if (d.away || !d.mac) return null;
    return s.peers.find((p) => this.store.peers[p.id]?.lanMac === d.mac) ?? null;
  }

  snapshot() {
    const lanIf = this.ifaces?.lan ?? null;
    const gateway = this.ifaces?.gateway ?? null;
    const s = this.ts.status;

    const devices = Object.values(this.store.devices)
      .filter((d) => !lanIf || inCidr(d.ip, lanIf.cidr))
      .map((d) => {
        const vendor = vendorOf(d.mac);
        const randomMac = isRandomMac(d.mac);
        const peer = this.peerForDevice(d);
        const isGateway = d.ip === gateway;
        const kind = classify({
          isGateway, isSelf: d.self,
          mdnsTypes: (d.services ?? []).map((x) => x.type),
          ports: this.store.openPorts(`device:${d.key}`),
          vendor, randomMac,
          hostnames: [d.mdnsHost, d.dnsName, d.name].filter(Boolean),
          tsOS: peer?.os,
        });
        const rtt = d.self ? 0 : this.lan.rtt.get(d.ip) ?? null;
        return {
          key: d.key,
          label: this.labelFor(d),
          name: d.name ?? null,
          ip: d.ip,
          mac: d.mac,
          vendor,
          randomMac,
          hostname: d.mdnsHost ?? d.dnsName ?? null,
          mdnsName: d.mdnsName ?? null,
          services: d.services ?? [],
          type: kind.type,
          why: kind.why,
          self: !!d.self,
          gateway: isGateway,
          online: !d.away,
          rtt,
          firstSeen: d.firstSeen,
          lastSeen: d.lastSeen,
          ...this.portInfo('device', d.key),
          peerId: peer?.id ?? null,
        };
      })
      .sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));

    let tailnet = null;
    if (s) {
      const lanKeyFor = (p) => devices.find((d) => d.peerId === p.id)?.key ?? null;
      const peer = (p) => {
        const kind = classify({ tsOS: p.os, hostnames: [p.hostName] });
        return {
          ...p,
          label: this.peerLabel(p),
          name: this.store.peers[p.id]?.name ?? null,
          type: kind.type,
          ping: this.ts.pings[p.id] ?? null,
          lanKey: lanKeyFor(p),
          onLan: !!lanKeyFor(p),
          firstSeen: this.store.peers[p.id]?.firstSeen ?? null,
          ...this.portInfo('peer', p.id),
        };
      };
      tailnet = {
        state: s.state, version: s.version, name: s.tailnet, magicDNS: s.magicDNS, health: s.health,
        self: peer(s.self),
        peers: s.peers.map(peer).sort((a, b) => Number(b.online) - Number(a.online) || a.label.localeCompare(b.label)),
      };
    }

    const nc = this.ts.netcheck;
    const derp = this.ts.derp.map((r) => ({ ...r, latency: nc?.latency?.[r.id] ?? null, preferred: nc?.preferredDERP === r.id }));

    let home = this.store.settings.home ?? null;
    if (home) home = { ...home, source: 'custom' };
    else home = homeFromTimezone();
    if (!home) {
      const pref = derp.find((r) => r.preferred);
      if (pref) home = { lat: pref.lat, lon: pref.lon, label: pref.name, source: 'derp' };
    }

    const virtual = {
      docker: (this.virtual?.networks ?? []).map((n) => ({
        ...n,
        up: !!this.ifaces?.list.find((i) => i.name === n.iface && i.up && n.containers.length),
        containers: n.containers.map((x) => ({ ...x, rtt: this.lan.rtt.get(x.ip) ?? null })),
      })),
      vpns: (this.ifaces?.list ?? []).filter((i) => i.kind === 'vpn').map((i) => ({ name: i.name, ip: i.ip, up: i.up })),
    };

    const snap = {
      generatedAt: now(),
      host: {
        hostname: osHostname(),
        iface: lanIf?.name ?? null,
        ip: lanIf?.ip ?? null,
        cidr: lanIf?.cidr ?? null,
        gateway,
      },
      lan: { at: this.lan.at, running: this.lan.running, sweepAvailable: this.lan.sweepAvailable },
      devices,
      tailnet,
      tailscaleAt: this.ts.at,
      derp,
      netcheck: nc,
      home,
      virtual,
      events: this.store.events.slice(0, 80),
      crawler: this.crawler.status(),
    };
    this.progress.evaluate(snap);
    snap.progress = this.progress.summary(snap);
    return snap;
  }
}
