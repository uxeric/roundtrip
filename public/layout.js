import { ms, ago } from './util.js';

// ------------------------------------------------------------ geometry ----

const C = 500;                  // centre of the 1000×1000 viewBox
const MS_MIN = 0.01, MS_MAX = 400;
const R_IN = 38, R_OUT = 378, R_HORIZON = 420;
const LOG_MIN = Math.log10(MS_MIN), LOG_SPAN = Math.log10(MS_MAX) - LOG_MIN;
const RAD = Math.PI / 180;

// Round-trip time to distance from the centre, on a log scale.
export function radius(v) {
  const t = Math.min(1, Math.max(0, (Math.log10(Math.max(v, MS_MIN)) - LOG_MIN) / LOG_SPAN));
  return R_IN + t * (R_OUT - R_IN);
}

// Compass bearing, north up, clockwise.
const polar = (r, deg) => ({ x: C + r * Math.sin(deg * RAD), y: C - r * Math.cos(deg * RAD) });

function bearing(from, to) {
  const φ1 = from.lat * RAD, φ2 = to.lat * RAD, Δλ = (to.lon - from.lon) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

function km(a, b) {
  const φ1 = a.lat * RAD, φ2 = b.lat * RAD;
  const h = Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

const TYPE_ORDER = ['router', 'network', 'computer', 'server', 'nas', 'apple', 'phone', 'tablet', 'media', 'speaker', 'printer', 'hub', 'iot', 'camera', 'console', 'unknown'];

// ------------------------------------------------------------- layout ----

export function layout(snap, { filters, expanded }) {
  const nodes = [];
  const edges = [];
  const home = snap.home;
  const regionByCode = new Map(snap.derp.map((r) => [r.code, r]));

  const angleOf = (region) => {
    if (!region || !home) return null;
    // A relay in your own city has no direction; park it due south.
    return km(home, region) < 60 ? 180 : bearing(home, region);
  };

  const tn = snap.tailnet;
  const peerById = new Map((tn?.peers ?? []).map((p) => [p.id, p]));
  const pathOf = (p) => {
    if (!p?.online) return 'off';
    if (p.ping?.path) return p.ping.path === 'direct' ? 'direct' : 'relay';
    return p.curAddr ? 'direct' : 'relay';
  };
  // A device is "new" for 15 minutes after it joined (not counting the first scan).
  const freshCutoff = Date.now() - 15 * 60_000;
  const freshKeys = new Set(snap.events.filter((e) => e.kind === 'new' && Date.parse(e.at) > freshCutoff).map((e) => e.subject));

  // --- you
  const selfDev = snap.devices.find((d) => d.self);
  nodes.push({
    id: 'self', kind: 'self', type: 'self', x: C, y: C, r: 17,
    label: selfDev?.label ?? snap.host.hostname,
    sub: snap.host.ip ?? '',
    halo: tn ? 'direct' : null,
    data: { device: selfDev, peer: tn?.self },
    labelPos: 'below',
  });

  // --- local devices
  // A machine on both networks shows up when either network is switched on.
  const shown = (d) => filters.lan || (filters.tailnet && d.peerId);
  const lan = snap.devices.filter((d) => !d.self && shown(d) && (d.online || filters.offline));
  lan.sort((a, b) => (TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)) || a.ip.localeCompare(b.ip, undefined, { numeric: true }));
  const step = 360 / Math.max(lan.length, 1);
  const lanStart = -step / 2 + 12;
  lan.forEach((d, i) => {
    const peer = d.peerId ? peerById.get(d.peerId) : null;
    const angle = lanStart + i * step;
    const r = !d.online ? R_HORIZON : radius(d.rtt ?? 2.5);
    const p = polar(r, angle);
    const halo = peer && filters.tailnet ? pathOf(peer) : null;
    nodes.push({
      id: `lan:${d.key}`, kind: 'lan', type: d.type, ...p, r: 11, angle,
      label: d.label,
      sub: !d.online ? `last seen ${ago(d.lastSeen)}` : d.rtt != null ? ms(d.rtt) : 'no ping reply',
      classes: [!d.online && 'offline', d.online && d.rtt == null && 'silent'],
      halo, fresh: freshKeys.has(d.key),
      data: { device: d, peer },
    });
    edges.push({ id: `e:lan:${d.key}`, cls: halo === 'direct' ? 'direct' : d.online ? 'air' : null, path: ['self', `lan:${d.key}`] });
  });

  // --- relay cities
  const usedRegions = new Set();
  for (const p of tn?.peers ?? []) {
    if (p.online && pathOf(p) === 'relay') usedRegions.add(p.ping?.via || p.relay);
  }
  if (filters.relays && home) {
    for (const r of snap.derp) {
      const angle = angleOf(r);
      const rr = r.latency != null ? radius(r.latency) : R_OUT;
      const major = r.preferred || usedRegions.has(r.code);
      nodes.push({
        id: `derp:${r.code}`, kind: 'derp', type: 'derp', ...polar(rr, angle), r: 4.5, angle,
        label: major ? r.name : r.code,
        sub: major && r.latency != null ? ms(r.latency) : '',
        classes: [r.preferred && 'preferred', usedRegions.has(r.code) && 'used', !major && 'minor'],
        data: { region: r },
      });
    }
  }

  // --- tailnet peers that aren't already on the map as a local device
  if (filters.tailnet && tn) {
    const loose = tn.peers.filter((p) => !p.lanKey && (p.online || filters.offline));
    const groups = new Map();
    for (const p of loose) {
      const path = pathOf(p);
      const regionCode = path === 'relay' && p.ping?.via ? p.ping.via : p.relay;
      const region = regionByCode.get(regionCode);
      let angle = angleOf(region);
      if (angle == null) angle = 200;
      // Offline machines share one fan on the horizon so they never stack.
      const gk = path === 'off' ? 'off' : `${path}:${regionCode}`;
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push({ p, path, region, angle });
    }
    for (const list of groups.values()) {
      const base = list.find((g) => g.region)?.angle ?? list[0].angle;
      list.forEach((g, i) => {
        if (g.path === 'off') g.angle = base;
        const { p, path, region } = g;
        const spread = path === 'off' ? 15 : 9;
        const angle = g.angle + (i - (list.length - 1) / 2) * spread + (list.length === 1 && path !== 'off' ? 6 : 0);
        let r;
        if (path === 'off') r = R_HORIZON;
        else if (p.ping?.ms != null) r = radius(p.ping.ms);
        else r = radius((region?.latency ?? 80) * 1.6);
        if (path === 'relay' && region?.latency != null) r = Math.max(r, radius(region.latency) + 26);
        nodes.push({
          id: `ts:${p.id}`, kind: 'peer', type: p.type, ...polar(Math.min(r, R_HORIZON), angle), r: 11, angle,
          label: p.label,
          sub: path === 'off' ? `offline, ${p.lastSeen ? `seen ${ago(p.lastSeen)}` : 'never seen'}`
            : p.ping?.failed ? 'no ping reply'
            : p.ping ? `${ms(p.ping.ms)}${path === 'relay' ? ` via ${p.ping.via}` : ''}` : 'measuring',
          classes: [path === 'off' && 'offline', p.ping?.failed && 'silent'],
          halo: path, fresh: false,
          data: { peer: p },
        });
        const via = path === 'relay' && filters.relays && region ? [`derp:${region.code}`] : [];
        edges.push({ id: `e:ts:${p.id}`, cls: path === 'off' ? null : path, path: ['self', ...via, `ts:${p.id}`] });
      });
    }
  }

  // --- this machine's virtual networks
  const v = snap.virtual;
  const containers = v.docker.flatMap((n) => n.containers.map((x) => ({ ...x, network: n })));
  const vpns = v.vpns.filter((x) => x.up && x.ip);
  if (filters.lan && (containers.length || vpns.length)) {
    const angle = lanStart + step / 2;
    const rtts = containers.map((x) => x.rtt).filter((x) => x != null);
    const avg = rtts.length ? rtts.reduce((a, b) => a + b, 0) / rtts.length : 0.05;
    const parts = [containers.length && `${containers.length} container${containers.length === 1 ? '' : 's'}`, vpns.length && `${vpns.length} VPN`].filter(Boolean);
    nodes.push({
      id: 'virt', kind: 'cluster', type: 'containers', ...polar(radius(avg) + (expanded ? -10 : 0), angle), r: 10, angle,
      label: 'Virtual networks', sub: parts.join(', '),
      classes: ['cluster'], data: { virtual: v },
    });
    edges.push({ id: 'e:virt', cls: 'virt', path: ['self', 'virt'] });
    if (expanded) {
      const items = [...containers.map((x) => ({ kind: 'container', x })), ...vpns.map((x) => ({ kind: 'vpn', x }))];
      items.forEach((it, i) => {
        const a = angle + 30 + i * 26;
        const r = radius(it.kind === 'container' ? (it.x.rtt ?? 0.04) : 0.06) + 16;
        const id = it.kind === 'container' ? `ctr:${it.x.name}` : `vpn:${it.x.name}`;
        nodes.push({
          id, kind: it.kind, type: it.kind === 'container' ? 'container' : 'vpn', ...polar(r, a), r: 7.5, angle: a,
          label: it.x.name,
          sub: it.kind === 'container' ? `${it.x.ip}${it.x.rtt != null ? `, ${ms(it.x.rtt)}` : ''}` : `VPN tunnel ${it.x.ip}`,
          classes: ['container'], data: it,
        });
        edges.push({ id: `e:${id}`, cls: 'virt', path: ['virt', id] });
      });
    }
  }

  separate(nodes);
  return { nodes, edges: edges.filter((e) => e.cls) };
}

// Radius is data (round-trip time), but a local device's angle is arbitrary.
// When two nodes collide, swing the local one around its ring until it's clear.
function separate(nodes) {
  const movable = (n) => n.kind === 'lan' || n.kind === 'container' || n.kind === 'vpn';
  const solid = nodes.filter((n) => n.kind !== 'self');
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (const a of solid) {
      if (!movable(a)) continue;
      for (const b of solid) {
        if (a === b) continue;
        const need = a.r + b.r + (b.kind === 'derp' ? 10 : 22);
        if (Math.hypot(a.x - b.x, a.y - b.y) >= need) continue;
        const r = Math.hypot(a.x - C, a.y - C) || 1;
        const side = Math.sign(((a.angle - (b.angle ?? a.angle) + 540) % 360) - 180) || 1;
        a.angle += side * (need / r) * (180 / Math.PI) * 0.6;
        Object.assign(a, polar(r, a.angle));
        moved = true;
      }
    }
    if (!moved) break;
  }
}

// ------------------------------------------------------ label placement ----

export function naturalSide(n) {
  if (n.labelPos) return n.labelPos;
  const dx = n.x - C, dy = n.y - C;
  if (Math.abs(dx) < 34) return dy < 0 ? 'above' : 'below';
  return dx > 0 ? 'right' : 'left';
}
