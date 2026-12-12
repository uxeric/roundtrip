import { glyph } from './glyphs.js';
import { esc, ms, ago } from './util.js';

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

const ALTERNATIVES = {
  right: ['right', 'below', 'above', 'left'],
  left: ['left', 'below', 'above', 'right'],
  below: ['below', 'right', 'left', 'above'],
  above: ['above', 'right', 'left', 'below'],
};

function labelBox(n, side) {
  const minor = n.classes?.includes('minor');
  const perChar = n.kind === 'derp' ? (minor ? 5.9 : 6.9) : n.kind === 'self' ? 9.6 : 7.7;
  const w = Math.max(n.label.length * perChar, (n.sub?.length ?? 0) * 6.2);
  const h = n.sub ? 30 : 15;
  const gap = n.r + 7;
  if (side === 'right') return { x: n.x + gap, y: n.y - 12, w, h };
  if (side === 'left') return { x: n.x - gap - w, y: n.y - 12, w, h };
  if (side === 'below') return { x: n.x - w / 2, y: n.y + gap, w, h };
  return { x: n.x - w / 2, y: n.y - gap - h, w, h };
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const PRIORITY = { self: 0, lan: 1, peer: 2, cluster: 3, container: 4, vpn: 4, derp: 5 };

// Greedy: important labels claim space first; each tries its natural side,
// then the others. Minor relay codes that can't fit are dropped.
export function placeLabels(nodes) {
  const taken = nodes.map((n) => ({ x: n.x - n.r - 2, y: n.y - n.r - 2, w: 2 * n.r + 4, h: 2 * n.r + 4, id: n.id }));
  const order = [...nodes].sort((a, b) =>
    (PRIORITY[a.kind] - PRIORITY[b.kind]) || (Number(a.classes?.includes('minor') ?? 0) - Number(b.classes?.includes('minor') ?? 0)));
  for (const n of order) {
    const natural = naturalSide(n);
    let chosen = null;
    for (const side of ALTERNATIVES[natural]) {
      const box = labelBox(n, side);
      if (!taken.some((t) => t.id !== n.id && overlaps(box, t))) { chosen = { side, box }; break; }
    }
    if (!chosen) {
      if (n.kind === 'derp' && n.classes?.includes('minor')) { n.hideLabel = true; continue; }
      chosen = { side: natural, box: labelBox(n, natural) };
    }
    n.side = chosen.side;
    taken.push({ ...chosen.box, id: `${n.id}:label` });
  }
}

// -------------------------------------------------------------- render ----

const svgNS = 'http://www.w3.org/2000/svg';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export class MapView {
  constructor(svg, { onSelect, onHover }) {
    this.svg = svg;
    this.vp = svg.querySelector('#viewport');
    this.gContours = svg.querySelector('#contours');
    this.gEdges = svg.querySelector('#edges');
    this.gNodes = svg.querySelector('#nodes');
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.nodeEls = new Map();
    this.edgeEls = new Map();
    this.pos = new Map();      // id -> current {x, y}
    this.target = new Map();
    this.from = new Map();
    this.model = { nodes: [], edges: [] };
    this.selected = null;
    this.hovered = null;
    this.view = { x: 0, y: 0, w: 1000, h: 1000 };
    this.drawContours();
    this.bindPointer();
    this.fit();
    new ResizeObserver(() => { if (this.fitted) this.fit(); }).observe(svg);
  }

  drawContours() {
    const major = [0.1, 1, 10, 100];
    const minor = [0.03, 0.3, 3, 30, 300];
    let html = '';
    for (const m of minor) html += `<circle class="ring minor" cx="${C}" cy="${C}" r="${radius(m)}"/>`;
    for (const m of major) html += `<circle class="ring" cx="${C}" cy="${C}" r="${radius(m)}"/>`;
    html += `<circle class="ring horizon" cx="${C}" cy="${C}" r="${R_HORIZON}"/>`;
    for (let a = 0; a < 360; a += 15) {
      const len = a % 90 === 0 ? 10 : 5;
      const p1 = polar(R_HORIZON + 6, a), p2 = polar(R_HORIZON + 6 + len, a);
      if (a !== 0) html += `<line class="compass" x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}"/>`;
    }
    const n = polar(R_HORIZON + 20, 0);
    html += `<text class="compass-n" x="${n.x}" y="${n.y + 4}">N</text>`;
    const labelAt = 152;
    for (const m of major) {
      const p = polar(radius(m), labelAt);
      html += `<text class="ring-label" x="${p.x + 4}" y="${p.y}" dominant-baseline="middle">${m < 1 ? '0.1 ms' : `${m} ms`}</text>`;
    }
    const h = polar(R_HORIZON, labelAt);
    html += `<text class="ring-label" x="${h.x + 4}" y="${h.y}" dominant-baseline="middle">offline</text>`;
    this.gContours.innerHTML = html;
  }

  update(snap, state) {
    this.selected = state.selected;
    this.model = layout(snap, state);
    placeLabels(this.model.nodes);
    const seen = new Set();

    for (const n of this.model.nodes) {
      seen.add(n.id);
      let el = this.nodeEls.get(n.id);
      if (!el) {
        el = document.createElementNS(svgNS, 'g');
        el.dataset.id = n.id;
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        this.gNodes.appendChild(el);
        this.nodeEls.set(n.id, el);
        this.pos.set(n.id, { x: n.x, y: n.y });
      }
      const sig = JSON.stringify([n.label, n.sub, n.type, n.halo, n.fresh, n.classes, n.r, this.labelSide(n), n.hideLabel]);
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.innerHTML = this.nodeMarkup(n);
      }
      el.setAttribute('class', ['node', n.kind, ...(n.classes ?? []).filter(Boolean), n.id === this.selected && 'selected'].filter(Boolean).join(' '));
      el.setAttribute('aria-label', `${n.label}${n.sub ? `, ${n.sub}` : ''}`);
      this.from.set(n.id, { ...this.pos.get(n.id) });
      this.target.set(n.id, { x: n.x, y: n.y });
    }
    for (const [id, el] of this.nodeEls) {
      if (!seen.has(id)) { el.remove(); this.nodeEls.delete(id); this.pos.delete(id); }
    }

    const seenE = new Set();
    for (const e of this.model.edges) {
      seenE.add(e.id);
      let el = this.edgeEls.get(e.id);
      if (!el) {
        el = document.createElementNS(svgNS, 'path');
        this.gEdges.appendChild(el);
        this.edgeEls.set(e.id, el);
      }
      el.dataset.cls = e.cls;
    }
    for (const [id, el] of this.edgeEls) {
      if (!seenE.has(id)) { el.remove(); this.edgeEls.delete(id); }
    }

    this.applyFocus();
    this.animate();
  }

  labelSide(n) {
    return n.side ?? naturalSide(n);
  }

  nodeMarkup(n) {
    const side = this.labelSide(n);
    const gap = n.r + 7;
    let tx = 0, ty = 0, anchor = 'start';
    if (side === 'right') { tx = gap; ty = n.sub ? -2 : 4; }
    if (side === 'left') { tx = -gap; ty = n.sub ? -2 : 4; anchor = 'end'; }
    if (side === 'below') { ty = gap + 10; anchor = 'middle'; }
    if (side === 'above') { ty = -gap - (n.sub ? 16 : 4); anchor = 'middle'; }
    const text = n.hideLabel ? '' : `<text class="label" x="${tx}" y="${ty}" text-anchor="${anchor}">${esc(n.label)}</text>` +
      (n.sub ? `<text class="sub" x="${tx}" y="${ty + 14}" text-anchor="${anchor}">${esc(n.sub)}</text>` : '');

    if (n.kind === 'derp') {
      const s = n.r;
      return `<circle class="hit" r="12"/><path class="pin" d="M0 ${-s}L${s} 0 0 ${s} ${-s} 0z"/>${text}`;
    }
    const halo = n.halo ? `<circle class="halo ${n.halo}" r="${n.r + 4.5}"/>` : '';
    const fresh = n.fresh ? `<circle class="fresh" r="${n.r + 8}"/><circle class="fresh pulse" r="${n.r + 8}"/>` : '';
    const scale = n.r >= 15 ? 1.1 : n.r <= 8 ? 0.65 : 0.86;
    return `<circle class="hit" r="${n.r + 10}"/>${fresh}${halo}<circle class="disc" r="${n.r}"/>${glyph(n.type, 16 * scale)}${text}`;
  }

  // Tween nodes to their new places; edges follow every frame.
  animate() {
    cancelAnimationFrame(this.raf);
    const dur = reduceMotion.matches ? 0 : 750;
    const t0 = performance.now();
    const ease = (t) => 1 - (1 - t) ** 3;
    const frame = (now) => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1;
      const k = ease(t);
      for (const [id, to] of this.target) {
        const from = this.from.get(id) ?? to;
        const p = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        this.pos.set(id, p);
        this.nodeEls.get(id)?.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
      }
      this.drawEdges();
      if (t < 1) this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  drawEdges() {
    for (const e of this.model.edges) {
      const el = this.edgeEls.get(e.id);
      const pts = e.path.map((id) => this.pos.get(id)).filter(Boolean);
      if (!el || pts.length < 2) continue;
      el.setAttribute('d', `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`);
    }
  }

  // Highlight one node and everything it connects through.
  applyFocus() {
    const focus = this.hovered ?? this.selected;
    const litNodes = new Set();
    const litEdges = new Set();
    if (focus) {
      litNodes.add(focus).add('self');
      for (const e of this.model.edges) {
        if (e.path.includes(focus)) { litEdges.add(e.id); e.path.forEach((id) => litNodes.add(id)); }
      }
      if (focus === 'self') this.model.nodes.forEach((n) => litNodes.add(n.id));
    }
    this.svg.classList.toggle('focusing', !!focus && focus !== 'self');
    for (const [id, el] of this.nodeEls) {
      el.classList.toggle('lit', litNodes.has(id));
      el.classList.toggle('selected', id === this.selected);
    }
    for (const e of this.model.edges) {
      const el = this.edgeEls.get(e.id);
      if (!el) continue;
      const lit = litEdges.has(e.id);
      const flowing = lit && (e.cls === 'direct' || e.cls === 'relay');
      el.setAttribute('class', `edge ${e.cls}${lit ? ' lit' : ''}${flowing ? ' flowing' : ''}`);
    }
  }

  hover(id) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.applyFocus();
  }

  nodeById(id) {
    return this.model.nodes.find((n) => n.id === id);
  }

  // --------------------------------------------------------- pan & zoom --

  setView(v) {
    this.view = v;
    this.svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  }

  zoom(factor, cx = this.view.x + this.view.w / 2, cy = this.view.y + this.view.h / 2) {
    const w = Math.min(2400, Math.max(140, this.view.w / factor));
    const k = w / this.view.w;
    this.fitted = false;
    this.setView({ x: cx - (cx - this.view.x) * k, y: cy - (cy - this.view.y) * k, w, h: this.view.h * k });
  }

  // Fit the whole chart into the stage, leaving the left edge for the
  // legend when the window is wide enough to spare it.
  fit() {
    const W = this.svg.clientWidth || 1000, H = this.svg.clientHeight || 1000;
    const box = { x: -70, y: 34, w: 1140, h: 950 };
    const reserve = W > H * 1.15 ? Math.min(300, W - H) : 0;
    const s = Math.min((W - reserve) / box.w, H / box.h);
    const left = reserve + (W - reserve - box.w * s) / 2;
    const top = (H - box.h * s) / 2;
    this.fitted = true;
    this.setView({ x: box.x - left / s, y: box.y - top / s, w: W / s, h: H / s });
  }

  toSvg(evt) {
    const pt = new DOMPoint(evt.clientX, evt.clientY).matrixTransform(this.svg.getScreenCTM().inverse());
    return pt;
  }

  bindPointer() {
    const svg = this.svg;
    let drag = null;
    let suppressClick = false;

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = this.toSvg(e);
      this.zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false, id: e.pointerId };
    });
    svg.addEventListener('pointermove', (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 4) {
          drag.moved = true;
          svg.setPointerCapture(drag.id);
          svg.classList.add('panning');
        }
        if (drag.moved) {
          // With preserveAspectRatio "meet", one screen pixel is this many map units.
          const s = Math.max(drag.view.w / svg.clientWidth, drag.view.h / svg.clientHeight);
          this.fitted = false;
          this.setView({ ...drag.view, x: drag.view.x - dx * s, y: drag.view.y - dy * s });
          return;
        }
      }
      const node = e.target.closest?.('.node');
      this.hover(node ? node.dataset.id : null);
      this.onHover?.(node ? node.dataset.id : null, e);
    });
    const end = () => {
      if (drag?.moved) suppressClick = true;
      drag = null;
      svg.classList.remove('panning');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', () => { this.hover(null); this.onHover?.(null); });

    svg.addEventListener('click', (e) => {
      if (suppressClick) { suppressClick = false; return; }
      const node = e.target.closest('.node');
      this.onSelect(node ? node.dataset.id : null);
    });
    svg.addEventListener('dblclick', (e) => {
      if (!e.target.closest('.node')) this.fit();
    });
    svg.addEventListener('keydown', (e) => {
      const node = e.target.closest?.('.node');
      if (node && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.onSelect(node.dataset.id);
      }
    });
    svg.addEventListener('focusin', (e) => {
      const node = e.target.closest?.('.node');
      if (node) this.hover(node.dataset.id);
    });
    svg.addEventListener('focusout', () => this.hover(null));
  }
}
