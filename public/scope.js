import { layout, naturalSide, radius } from './layout.js';
import { describePort } from './ports.js';
import { COL, col, light } from './theme.js';

// The scope: the round-trip map (distance from the
// centre is latency, relay cities sit on their real bearing), drawn as an
// amber phosphor display.
//
// Three layers:
//   static   rings, links, nodes and labels; redrawn only when something changes
//   phosphor moving things (packets, beam, discovery rings); each frame fades
//            the previous one a little, so motion leaves a short afterglow
//   bloom    a blurred half-size copy of the phosphor, added on top
// Labels stay on the crisp static layer so text keeps full contrast.

export const CODES = {
  self: 'YOU', router: 'RTR', computer: 'CPU', phone: 'MOB', tablet: 'TAB', printer: 'PRN', hub: 'HUB',
  media: 'TV', speaker: 'SPK', iot: 'IOT', nas: 'NAS', server: 'SRV', camera: 'CAM', network: 'NET',
  console: 'GME', apple: 'APL', unknown: '???', containers: 'VRT', container: 'CTR', vpn: 'VPN',
};

const MONO = '"Departure Mono", ui-monospace, monospace';
const C = 500;
// The turn is remembered across visits.
const ROT_KEY = 'roundtrip-rotation';
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

const ease = (t) => 1 - (1 - t) ** 3;
const lerp = (a, b, t) => a + (b - a) * t;

export function nodeExposure(n) {
  const ports = n.data?.device?.ports ?? n.data?.peer?.ports ?? [];
  const risky = ports.filter((p) => describePort(p).warn);
  return { open: ports.length, risky };
}

export class Scope {
  constructor(canvas, { onSelect, onHover, onRotate }) {
    this.canvas = canvas;
    this.onRotate = onRotate;
    this.rot = ((Number(localStorage.getItem(ROT_KEY)) || 0) * Math.PI) / 180;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.staticCv = document.createElement('canvas');
    this.phCv = document.createElement('canvas');
    this.bloomCv = document.createElement('canvas');
    this.labelCv = document.createElement('canvas');
    this.nodes = [];
    this.edges = [];
    this.byId = new Map();
    this.pos = new Map();
    this.from = new Map();
    this.tweenStart = 0;
    this.packets = [];
    this.traffic = new Map(); // node id -> { up, down } bytes per second
    this.floats = [];
    this.rings = [];
    this.state = {};
    this.hovered = null;
    this.view = { s: 1, x: 0, y: 0 };
    this.fitted = true;
    this.dirty = true;
    this.selectT = 0;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bind();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.kick(); });
    this.kick();
  }

  // ------------------------------------------------------------ sizing --

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    for (const cv of [this.canvas, this.staticCv, this.phCv, this.labelCv]) {
      cv.width = Math.round(this.w * this.dpr);
      cv.height = Math.round(this.h * this.dpr);
    }
    this.bloomCv.width = Math.round(this.w / 2);
    this.bloomCv.height = Math.round(this.h / 2);
    if (this.fitted) this.fit();
    this.dirty = true;
  }

  fit() {
    const s = Math.min(this.w, this.h) / 1010;
    this.view = { s, x: this.w / 2 - C * s, y: this.h / 2 - C * s };
    this.fitted = true;
    this.dirty = true;
  }

  zoom(f, sx = this.w / 2, sy = this.h / 2) {
    const s = Math.min(6, Math.max(0.3, this.view.s * f));
    const k = s / this.view.s;
    this.view = { s, x: sx - (sx - this.view.x) * k, y: sy - (sy - this.view.y) * k };
    this.fitted = false;
    this.dirty = true;
  }

  // Rotation turns the whole map around you. Positions stay in layout space
  // and are turned on their way to the screen, so text stays upright.
  rotated(p) {
    if (!this.rot) return p;
    const c = Math.cos(this.rot), s = Math.sin(this.rot), dx = p.x - C, dy = p.y - C;
    return { x: C + dx * c - dy * s, y: C + dx * s + dy * c };
  }

  setRotation(rad) {
    const deg = ((((rad * 180) / Math.PI) % 360) + 540) % 360 - 180;
    this.rot = (deg * Math.PI) / 180;
    if (Math.abs(deg) < 0.05) { this.rot = 0; localStorage.removeItem(ROT_KEY); }
    else localStorage.setItem(ROT_KEY, deg.toFixed(1));
    this.dirty = true;
    this.kick();
    this.onRotate?.(this.rot);
  }

  toScreen(p) {
    const r = this.rotated(p);
    return { x: r.x * this.view.s + this.view.x, y: r.y * this.view.s + this.view.y };
  }

  // -------------------------------------------------------------- data --

  setData(snap, state) {
    this.snap = snap;
    const prevSelected = this.state.selected;
    this.state = state;
    if (state.selected !== prevSelected) this.selectT = performance.now();
    const view = state.view ?? 'all';
    const filters = { lan: view !== 'tailnet', tailnet: view !== 'local', relays: view !== 'local', offline: true };
    const { nodes, edges } = layout(snap, { filters, expanded: state.expanded });
    this.tweenStart = performance.now();
    // First data: everything flies out from you to where it belongs. This is
    // the page's one orchestrated moment.
    const boot = !this.booted;
    this.booted = true;
    if (boot && !reduce.matches) this.tweenStart += 250;
    for (const n of nodes) {
      if (boot && !reduce.matches) this.pos.set(n.id, { x: C, y: C });
      this.from.set(n.id, this.pos.get(n.id) ?? { x: n.x, y: n.y });
      if (!this.pos.has(n.id)) this.pos.set(n.id, { x: n.x, y: n.y });
      n.exposure = nodeExposure(n);
      n.rtt = n.data?.device?.rtt ?? n.data?.peer?.ping?.ms ?? n.data?.region?.latency ?? null;
    }
    this.nodes = nodes;
    this.edges = edges;
    this.byId = new Map(nodes.map((n) => [n.id, n]));
    for (const id of [...this.pos.keys()]) if (!this.byId.has(id)) this.pos.delete(id);
    this.dirty = true;
    this.kick();
  }

  // Effects the app asks for when real things happen.
  floatText(nodeId, text, color = COL.hot) {
    const n = this.byId.get(nodeId) ?? this.byId.get('self');
    if (!n) return;
    this.floats.push({ id: n.id, text, color, t0: performance.now() });
    this.kick();
  }

  ping(nodeId, color = COL.phosphor) {
    if (!this.byId.has(nodeId)) return;
    this.rings.push({ id: nodeId, color, t0: performance.now() });
    this.kick();
  }

  // -------------------------------------------------------- animation --

  kick() {
    if (this.raf) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  frame(now) {
    this.raf = null;
    if (document.hidden) return;
    // About 30 frames a second is plenty for afterglow and halves the cost
    // of a page that may sit open all day.
    if (now - (this.lastFrame ?? 0) < 30 && !this.dirty) { this.kick(); return; }
    this.lastFrame = now;
    const tweenT = Math.max(0, Math.min(1, (now - this.tweenStart) / (reduce.matches ? 1 : this.booted && !this.bootDone ? 1600 : 900)));
    if (tweenT >= 1) this.bootDone = true;
    if (tweenT < 1 || this.lastTween < 1) {
      for (const n of this.nodes) {
        const a = this.from.get(n.id) ?? n, k = ease(tweenT);
        this.pos.set(n.id, { x: lerp(a.x, n.x, k), y: lerp(a.y, n.y, k) });
      }
      this.dirty = true;
    }
    this.lastTween = tweenT;
    if (now - this.selectT < 320) this.dirty = true;

    if (this.dirty) { this.drawStatic(now); this.dirty = false; }

    const animate = !reduce.matches;
    this.drawPhosphor(now, animate);
    this.compose(now);

    const busy = animate || tweenT < 1 || this.floats.length || this.rings.length;
    if (busy) this.kick();
  }

  // ----------------------------------------------------------- static --

  drawStatic(now) {
    const ctx = this.staticCv.getContext('2d');
    const { s } = this.view;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.translate(this.view.x, this.view.y);
    ctx.scale(s, s);
    if (this.rot) { ctx.translate(C, C); ctx.rotate(this.rot); ctx.translate(-C, -C); }
    this.drawRings(ctx, s);
    this.drawEdges(ctx, s);
    ctx.restore();
    const lctx = this.labelCv.getContext('2d');
    lctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    lctx.clearRect(0, 0, this.w, this.h);
    this.lctx = lctx;
    this.drawNodes(ctx, now);
  }

  drawRings(ctx, s) {
    const lw = 1 / s;
    const ring = (ms, color, dash) => {
      ctx.beginPath();
      ctx.setLineDash(dash ? dash.map((d) => d / s) : []);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.arc(C, C, radius(ms), 0, Math.PI * 2);
      ctx.stroke();
    };
    for (const m of [0.03, 0.3, 3, 30, 300]) ring(m, col('ambient', 0.45), [1, 5]);
    for (const m of [0.1, 1, 10, 100]) ring(m, col('dim', 0.45));
    ctx.beginPath();
    ctx.setLineDash([2 / s, 6 / s]);
    ctx.strokeStyle = col('dim', 0.5);
    ctx.arc(C, C, 420, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Bearing ticks every 10°, long ones at the cardinal points.
    for (let a = 0; a < 360; a += 10) {
      const len = a % 90 === 0 ? 16 : a % 30 === 0 ? 9 : 4;
      const r0 = 428, rad = (a * Math.PI) / 180;
      ctx.beginPath();
      ctx.strokeStyle = a % 90 === 0 ? COL.dim : col('dim', 0.5);
      ctx.lineWidth = lw;
      ctx.moveTo(C + r0 * Math.sin(rad), C - r0 * Math.cos(rad));
      ctx.lineTo(C + (r0 + len) * Math.sin(rad), C - (r0 + len) * Math.cos(rad));
      ctx.stroke();
    }
    // Text stays upright: undo the turn, then put N wherever north went.
    ctx.save();
    if (this.rot) { ctx.translate(C, C); ctx.rotate(-this.rot); ctx.translate(-C, -C); }
    ctx.font = `${11 / s}px ${MONO}`;
    ctx.fillStyle = COL.dim;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const north = this.rotated({ x: C, y: C - 456 });
    ctx.fillText('N', north.x, north.y);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const at = (152 * Math.PI) / 180;
    for (const [m, t] of [[0.1, '0.1 ms'], [1, '1 ms'], [10, '10 ms'], [100, '100 ms']]) {
      const r = radius(m);
      ctx.fillStyle = col('dim', 0.8);
      ctx.fillText(t, C + r * Math.sin(at) + 5 / s, C - r * Math.cos(at));
    }
    ctx.fillText('no answer', C + 420 * Math.sin(at) + 5 / s, C - 420 * Math.cos(at));
    ctx.restore();
  }

  edgeStyle(e) {
    if (e.cls === 'direct') return { color: col('phosphor', 0.55), width: 1.4, dash: null };
    if (e.cls === 'relay') return { color: col('trace', 0.75), width: 1.4, dash: [6, 4] };
    if (e.cls === 'virt') return { color: col('dim', 0.5), width: 1, dash: [2, 3] };
    return { color: col('dim', 0.28), width: 1, dash: null };
  }

  focusSet() {
    const f = this.hovered ?? this.state.selected;
    if (!f || f === 'self') return null;
    const lit = new Set([f, 'self']);
    for (const e of this.edges) if (e.path.includes(f)) e.path.forEach((id) => lit.add(id));
    return lit;
  }

  drawEdges(ctx, s) {
    const lit = this.focusSet();
    for (const e of this.edges) {
      const pts = e.path.map((id) => this.pos.get(id)).filter(Boolean);
      if (pts.length < 2) continue;
      const st = this.edgeStyle(e);
      const on = !lit || e.path.every((id) => lit.has(id));
      ctx.globalAlpha = on ? 1 : 0.18;
      ctx.beginPath();
      ctx.setLineDash(st.dash ? st.dash.map((d) => d / s) : []);
      ctx.strokeStyle = st.color;
      ctx.lineWidth = (on && lit ? st.width * 1.6 : st.width) / s;
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      // A link carrying traffic glows; wider means more bytes. This also
      // shows traffic when motion is reduced.
      const rate = this.traffic.get(e.path[e.path.length - 1]);
      const total = rate ? rate.up + rate.down : 0;
      if (total >= MIN_RATE && e.cls) {
        ctx.setLineDash([]);
        ctx.strokeStyle = e.cls === 'relay' ? col('trace', 0.22) : col('phosphor', 0.2);
        ctx.lineWidth = (2 + 2.2 * Math.log10(total / MIN_RATE)) / s;
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  drawNodes(ctx, now) {
    const lit = this.focusSet();
    const targets = this.state.targets ?? new Set();
    const crawl = this.snap?.crawler?.current;
    const crawlId = crawl ? this.nodeForTarget(crawl.target) : null;
    // Relay cities underneath, devices on top.
    const order = [...this.nodes.filter((n) => n.kind === 'derp'), ...this.nodes.filter((n) => n.kind !== 'derp')];
    this.placeLabels(ctx);

    for (const n of order) {
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      const dim = lit && !lit.has(n.id);
      ctx.globalAlpha = dim ? 0.25 : 1;
      const off = n.classes?.includes('offline');
      const silent = n.classes?.includes('silent');

      if (n.kind === 'derp') {
        const used = n.classes?.includes('used'), pref = n.classes?.includes('preferred');
        ctx.strokeStyle = used ? COL.trace : pref ? COL.phosphor : COL.dim;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x - 4, p.y); ctx.lineTo(p.x + 4, p.y);
        ctx.moveTo(p.x, p.y - 4); ctx.lineTo(p.x, p.y + 4);
        ctx.stroke();
        this.label(ctx, n, p, { color: used ? COL.trace : pref ? COL.phosphor : col('dim', 0.85), alpha: dim ? 0.25 : 1 });
        continue;
      }

      const r = n.kind === 'self' ? 9 : n.kind === 'container' || n.kind === 'vpn' ? 4 : 6;
      const base = off ? COL.ambient : COL.phosphor;

      // Exposure: an ice ring with frost ticks.
      if (n.exposure.risky.length) {
        ctx.strokeStyle = COL.ice;
        ctx.lineWidth = 1.5;
        ctx.shadowColor = col('ice', 0.8);
        ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 9, 0, Math.PI * 2); ctx.stroke();
        ctx.shadowBlur = 0;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(p.x + Math.cos(a) * (r + 9), p.y + Math.sin(a) * (r + 9));
          ctx.lineTo(p.x + Math.cos(a) * (r + 13), p.y + Math.sin(a) * (r + 13));
          ctx.stroke();
        }
      }

      // Tailnet membership: an orbit, solid when direct, broken when relayed.
      if (n.halo) {
        ctx.strokeStyle = n.halo === 'direct' ? COL.phosphor : n.halo === 'relay' ? COL.trace : COL.ambient;
        ctx.lineWidth = 1.2;
        ctx.setLineDash(n.halo === 'direct' ? [] : [3, 3]);
        ctx.beginPath(); ctx.arc(p.x, p.y, r + 4.5, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }

      // The node itself.
      if (n.kind === 'self') {
        ctx.fillStyle = COL.hot;
        ctx.shadowColor = col('phosphor', 0.9);
        ctx.shadowBlur = 16;
        ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = COL.hot;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          ctx.beginPath();
          ctx.moveTo(p.x + dx * (r + 3), p.y + dy * (r + 3));
          ctx.lineTo(p.x + dx * (r + 9), p.y + dy * (r + 9));
          ctx.stroke();
        }
      } else if (n.kind === 'cluster' || n.kind === 'container' || n.kind === 'vpn') {
        ctx.strokeStyle = COL.dim;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(p.x - r, p.y - r, r * 2, r * 2);
      } else {
        ctx.fillStyle = COL.void;
        ctx.strokeStyle = base;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(off || silent ? [2, 2] : []);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.setLineDash([]);
        if (!off && !silent) {
          ctx.fillStyle = n.exposure.risky.length ? COL.ice : COL.phosphor;
          ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Layers unlocked by finished quests.
      const ov = this.state.overlays;
      if (ov?.has('macflags') && n.data?.device?.randomMac && !off) {
        const dx = p.x + r + 6, dy = p.y - r - 6;
        ctx.strokeStyle = COL.soft;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(dx, dy - 4); ctx.lineTo(dx + 4, dy); ctx.lineTo(dx, dy + 4); ctx.lineTo(dx - 4, dy); ctx.closePath(); ctx.stroke();
      }
      if (ov?.has('nat') && n.kind === 'self' && this.snap?.netcheck) {
        const nc = this.snap.netcheck;
        ctx.font = '11px "Departure Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = COL.soft;
        ctx.fillText(`${nc.mappingVariesByDestIP ? 'hard' : 'easy'} NAT${nc.upnp || nc.pmp || nc.pcp ? ', port mapping' : ''}`, p.x, p.y - r - 16);
        ctx.textAlign = 'start';
      }

      // Quest targets get a lock: four chevrons.
      if (targets.has(n.id)) {
        ctx.strokeStyle = this.state.targetColor ?? COL.hot;
        ctx.lineWidth = 1.5;
        const d = r + 16;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ctx.beginPath();
          ctx.moveTo(p.x + sx * d, p.y + sy * (d - 6));
          ctx.lineTo(p.x + sx * d, p.y + sy * d);
          ctx.lineTo(p.x + sx * (d - 6), p.y + sy * d);
          ctx.stroke();
        }
      }

      // Selection reticle snaps in from wide to tight.
      if (n.id === this.state.selected) {
        const k = ease(Math.min(1, (now - this.selectT) / 300));
        const d = lerp(40, r + 11, k);
        ctx.strokeStyle = COL.hot;
        ctx.lineWidth = 1.6;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ctx.beginPath();
          ctx.moveTo(p.x + sx * d, p.y + sy * (d - 7));
          ctx.lineTo(p.x + sx * d, p.y + sy * d);
          ctx.lineTo(p.x + sx * (d - 7), p.y + sy * d);
          ctx.stroke();
        }
      }

      // The crawler's current target shows how far the current step has got.
      if (crawlId === n.id) {
        const pct = (crawl.progress ?? 0) / 100;
        ctx.strokeStyle = COL.hot;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, pct));
        ctx.stroke();
      }

      const highlight = n.id === this.state.selected || n.id === this.hovered;
      this.label(ctx, n, p, {
        color: off ? COL.ambient : n.exposure.risky.length ? COL.ice : highlight ? COL.hot : COL.phosphor,
        alpha: dim ? 0.25 : 1,
      });
    }
    ctx.globalAlpha = 1;
  }

  // Where a label sits for a given side, in screen pixels, measured with the
  // real font so placement matches what gets drawn.
  labelGeom(ctx, n, p, side, push = 0) {
    const big = n.kind === 'self';
    const small = n.kind === 'derp' && !n.classes?.includes('used') && !n.classes?.includes('preferred');
    const size = big ? 15 : small ? 10.5 : 12;
    const code = n.kind === 'derp' ? null : CODES[n.type] ?? null;
    ctx.font = `${size}px ${MONO}`;
    const codeText = code ? `${code} ` : '';
    const wCode = ctx.measureText(codeText).width;
    let w = wCode + ctx.measureText(n.label).width;
    let wSub = 0;
    if (n.sub) { ctx.font = `10.5px ${MONO}`; wSub = ctx.measureText(n.sub).width; }
    const r = (n.kind === 'self' ? 18 : n.kind === 'derp' ? 7 : 13) + push;
    const h = size + (n.sub ? 14 : 3);
    const boxW = Math.max(w, wSub + (side === 'right' ? wCode : 0));
    let x, top;
    if (side === 'right') { x = p.x + r; top = p.y - size + (n.sub ? 0 : 5); }
    else if (side === 'left') { x = p.x - r - boxW; top = p.y - size + (n.sub ? 0 : 5); }
    else if (side === 'below') { x = p.x - boxW / 2; top = p.y + r - 2; }
    else { x = p.x - boxW / 2; top = p.y - r - h + 2; }
    x = Math.max(4, Math.min(this.w - boxW - 4, x));
    return { x, top, w: boxW, wName: w, h, size, code, codeText, wCode, wSub, side };
  }

  // Greedy placement in screen space: you first, then local devices, tailnet
  // peers, virtual networks, relay cities. Each label tries its natural side,
  // then the others; small relay codes that don't fit are dropped.
  placeLabels(ctx) {
    const PRI = { self: 0, lan: 1, peer: 2, cluster: 3, container: 4, vpn: 4, derp: 5 };
    const taken = [];
    for (const n of this.nodes) {
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      if (n.kind === 'derp' && !n.classes?.includes('used')) continue; // labels may cover idle relay crosses
      const r = n.kind === 'derp' ? 5 : 10;
      taken.push({ x: p.x - r, top: p.y - r, w: 2 * r, h: 2 * r, id: n.id });
    }
    taken.push({ x: this.w - 130, top: this.h - 46, w: 130, h: 46, id: 'zoom' }); // zoom buttons
    taken.push({ x: 0, top: 0, w: 250, h: 50, id: 'views' }); // network switch
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.top < b.top + b.h && b.top < a.top + a.h;
    const order = [...this.nodes].sort((a, b) => (PRI[a.kind] ?? 9) - (PRI[b.kind] ?? 9)
      || Number(a.classes?.includes('minor') ?? 0) - Number(b.classes?.includes('minor') ?? 0));
    const ALT = { right: ['right', 'left', 'below', 'above'], left: ['left', 'right', 'below', 'above'], below: ['below', 'above', 'right', 'left'], above: ['above', 'below', 'right', 'left'] };
    for (const n of order) {
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      const natural = naturalSide({ labelPos: n.labelPos, ...this.rotated(this.pos.get(n.id) ?? n) });
      let g = null;
      search: for (const push of [0, 14, 30]) {
        for (const side of ALT[natural] ?? ALT.right) {
          const c = this.labelGeom(ctx, n, p, side, push);
          if (!taken.some((t) => t.id !== n.id && hit(c, t))) { g = c; break search; }
        }
        if (n.kind === 'derp' && !n.classes?.includes('used') && !n.classes?.includes('preferred')) break;
      }
      // No free spot: hide it unless it must show. It still appears on hover.
      const must = n.kind === 'self' || n.id === this.state.selected || n.id === this.hovered || n.classes?.includes('used');
      if (!g && !must) { n.place = null; continue; }
      g ??= this.labelGeom(ctx, n, p, natural);
      n.place = g;
      taken.push({ ...g, id: `${n.id}:label` });
    }
  }

  label(_ctx, n, p, { color, alpha = 1 }) {
    const g = n.place;
    if (!g) return;
    // Labels go on their own layer, composited above the phosphor, so moving
    // light never washes out text.
    const ctx = this.lctx;
    ctx.globalAlpha = alpha;
    const base = g.top + g.size - 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // A dark plate keeps text readable over links and rings.
    ctx.fillStyle = col('void', 0.8);
    ctx.fillRect(g.x - 2, g.top, g.w + 4, g.h);
    ctx.font = `${g.size}px ${MONO}`;
    const nx = g.side === 'left' ? g.x + g.w - g.wName : g.side === 'right' ? g.x : g.x + (g.w - g.wName) / 2;
    if (g.code) { ctx.fillStyle = COL.dim; ctx.fillText(g.codeText, nx, base); }
    ctx.fillStyle = color;
    ctx.fillText(n.label, nx + g.wCode, base);
    if (n.sub) {
      ctx.font = `10.5px ${MONO}`;
      ctx.fillStyle = n.halo === 'relay' ? col('trace', 0.9) : COL.dim;
      const sx = g.side === 'left' ? g.x + g.w - g.wSub : g.side === 'right' ? g.x + g.wCode : g.x + (g.w - g.wSub) / 2;
      ctx.fillText(n.sub, sx, base + 13);
    }
    ctx.globalAlpha = 1;
  }

  nodeForTarget(target) {
    if (!target) return null;
    if (target.startsWith('device:')) {
      const key = target.slice(7);
      const dev = this.snap.devices.find((d) => d.key === key);
      return dev?.self ? 'self' : `lan:${key}`;
    }
    if (target.startsWith('peer:')) return `ts:${target.slice(5)}`;
    return null;
  }

  // ---------------------------------------------------------- phosphor --

  drawPhosphor(now, animate) {
    const ctx = this.phCv.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Fade what was there: this is the afterglow.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = `rgba(0,0,0,${animate ? 0.24 : 1})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'lighter';

    // Node cores glow, so a node that moves leaves a trail.
    for (const n of this.nodes) {
      if (n.kind === 'derp' || n.classes?.includes('offline')) continue;
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      ctx.fillStyle = n.exposure.risky.length ? col('ice', 0.55) : col('phosphor', 0.5);
      ctx.beginPath(); ctx.arc(p.x, p.y, n.kind === 'self' ? 5 : 3, 0, Math.PI * 2); ctx.fill();
    }

    if (animate) {
      this.spawnPackets(now);
      this.drawPackets(ctx, now);
      this.drawBeam(ctx, now);
    }

    // Discovery rings expand once from a node.
    this.rings = this.rings.filter((r) => now - r.t0 < 1400);
    for (const r of this.rings) {
      const n = this.byId.get(r.id);
      if (!n) continue;
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      const k = (now - r.t0) / 1400;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 8 + k * 70, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Packets are real traffic. Each link emits light in proportion to the
  // bytes per second measured on it (log scale): outgoing light travels away
  // from you, incoming light travels towards you. A link with no traffic stays
  // dark. Travel time is scaled from the measured round-trip time.
  spawnPackets(now) {
    const dt = Math.min(0.1, (now - (this.lastSpawn ?? now)) / 1000);
    this.lastSpawn = now;
    this.emit ??= new Map();
    for (const e of this.edges) {
      if (!e.cls) continue;
      const end = this.byId.get(e.path[e.path.length - 1]);
      const rate = end && this.traffic.get(end.id);
      if (!rate) continue;
      const dur = Math.max(260, Math.min(1800, 260 + (end.rtt ?? 1) * 4));
      const acc = this.emit.get(e.id) ?? { up: 0, down: 0 };
      for (const dir of ['up', 'down']) {
        acc[dir] += packetsPerSecond(rate[dir]) * dt;
        while (acc[dir] >= 1) {
          acc[dir] -= 1;
          this.packets.push({ e, t0: now - Math.random() * 30, dur, out: dir === 'up', size: packetSize(rate[dir]), relay: e.cls === 'relay' });
        }
      }
      this.emit.set(e.id, acc);
    }
    if (this.packets.length > 600) this.packets.splice(0, this.packets.length - 600);
  }

  drawPackets(ctx, now) {
    this.packets = this.packets.filter((pk) => now - pk.t0 < pk.dur);
    for (const pk of this.packets) {
      const pts = pk.e.path.map((id) => this.pos.get(id)).filter(Boolean).map((p) => this.toScreen(p));
      if (pts.length < 2) continue;
      const k = (now - pk.t0) / pk.dur;
      const p = pointAlong(pts, pk.out ? k : 1 - k);
      ctx.fillStyle = pk.relay ? col('trace', 0.95) : pk.out ? col('hot', 0.95) : col('phosphor', 0.95);
      ctx.beginPath(); ctx.arc(p.x, p.y, pk.size, 0, Math.PI * 2); ctx.fill();
    }
  }

  setTraffic(map) {
    this.traffic = map;
    this.dirty = true;
    this.kick();
  }

  // A narrow beam from you to whatever the crawler is probing right now,
  // with a pulse travelling outwards.
  drawBeam(ctx, now) {
    const crawl = this.snap?.crawler?.current;
    const id = crawl ? this.nodeForTarget(crawl.target) : null;
    if (!id || id === 'self' || !this.pos.has(id)) return;
    const a = this.toScreen({ x: C, y: C });
    const b = this.toScreen(this.pos.get(id));
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, col('hot', 0.0));
    g.addColorStop(1, col('hot', 0.06));
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const half = Math.max(4, len * 0.03);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x + Math.cos(ang + Math.PI / 2) * half, b.y + Math.sin(ang + Math.PI / 2) * half);
    ctx.lineTo(b.x + Math.cos(ang - Math.PI / 2) * half, b.y + Math.sin(ang - Math.PI / 2) * half);
    ctx.closePath();
    ctx.fill();
    const t = ((now / 1100) % 1);
    const p = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
    ctx.fillStyle = col('hot', 0.5);
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
  }

  // ------------------------------------------------------------ compose --

  compose(now) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COL.void;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const b = this.bloomCv.getContext('2d');
    b.clearRect(0, 0, this.bloomCv.width, this.bloomCv.height);
    b.filter = 'blur(5px)';
    b.drawImage(this.phCv, 0, 0, this.bloomCv.width, this.bloomCv.height);
    b.filter = 'none';

    ctx.drawImage(this.staticCv, 0, 0);
    // Light adds up to white on a light theme, so there the glow is laid on
    // normally and the bloom is fainter.
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    ctx.globalAlpha = light ? 0.35 : 0.9;
    ctx.drawImage(this.bloomCv, 0, 0, this.canvas.width, this.canvas.height);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.phCv, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.labelCv, 0, 0);

    // XP and other floating text rises from the node that earned it.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.floats = this.floats.filter((f) => now - f.t0 < 2000);
    for (const f of this.floats) {
      const n = this.byId.get(f.id);
      if (!n) continue;
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      const k = (now - f.t0) / 2000;
      ctx.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
      ctx.font = `15px ${MONO}`;
      ctx.fillStyle = f.color;
      ctx.shadowColor = col('phosphor', 0.8);
      ctx.shadowBlur = 12;
      ctx.textAlign = 'center';
      ctx.fillText(f.text, p.x, p.y - 22 - ease(k) * 46);
      ctx.shadowBlur = 0;
      ctx.textAlign = 'left';
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------- input --

  hit(sx, sy) {
    let best = null, bd = 16;
    for (const n of this.nodes) {
      const p = this.toScreen(this.pos.get(n.id) ?? n);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  setHover(id, evt) {
    if (this.hovered !== id) { this.hovered = id; this.dirty = true; this.kick(); }
    this.onHover?.(id ? this.byId.get(id) : null, evt);
  }

  bind() {
    const cv = this.canvas;
    let drag = null, suppress = false;
    const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = local(e); this.zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y); this.kick(); }, { passive: false });
    // Drag on empty space turns the map around you. Middle-drag, right-drag or
    // shift-drag pans, from anywhere. A left press on a node is a click.
    cv.addEventListener('pointerdown', (e) => {
      const p = local(e);
      if (e.button === 1) e.preventDefault(); // no autoscroll
      const pan = e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey);
      if (!pan && (e.button !== 0 || this.hit(p.x, p.y))) return;
      const c = this.toScreen({ x: C, y: C });
      drag = { ...p, mode: pan ? 'pan' : 'rotate', view: { ...this.view }, rot: this.rot, c, a0: Math.atan2(p.y - c.y, p.x - c.x), moved: false, id: e.pointerId, button: e.button };
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointermove', (e) => {
      const p = local(e);
      if (drag) {
        const dx = p.x - drag.x, dy = p.y - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 4) { drag.moved = true; try { cv.setPointerCapture(drag.id); } catch {} cv.classList.add(drag.mode === 'pan' ? 'panning' : 'turning'); }
        if (drag.moved) {
          if (drag.mode === 'pan') {
            this.view = { ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy };
            this.fitted = false; this.dirty = true; this.kick();
          } else if (Math.hypot(p.x - drag.c.x, p.y - drag.c.y) > 12) {
            this.setRotation(drag.rot + Math.atan2(p.y - drag.c.y, p.x - drag.c.x) - drag.a0);
          }
          return;
        }
      }
      const n = this.hit(p.x, p.y);
      this.setHover(n?.id ?? null, e);
    });
    // Only a left drag is followed by a click event to swallow.
    const end = () => { if (drag?.moved && drag.button === 0) suppress = true; drag = null; cv.classList.remove('panning', 'turning'); };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', () => this.setHover(null));
    cv.addEventListener('click', (e) => {
      if (suppress) { suppress = false; return; }
      const p = local(e);
      this.onSelect(this.hit(p.x, p.y)?.id ?? null);
    });
    cv.addEventListener('dblclick', () => { this.fit(); this.kick(); });
  }
}

// Below this, a link counts as quiet (keepalives and the like).
const MIN_RATE = 64;
const packetsPerSecond = (r) => (r < MIN_RATE ? 0 : Math.min(12, 0.8 + 2.4 * Math.log10(r / MIN_RATE)));
const packetSize = (r) => Math.min(3.4, 1.3 + 0.45 * Math.log10(Math.max(1, r / MIN_RATE)));

function pointAlong(pts, t) {
  const lens = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    lens.push(l);
    total += l;
  }
  let d = t * total;
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i] || i === lens.length - 1) {
      const k = lens[i] ? d / lens[i] : 0;
      return { x: lerp(pts[i].x, pts[i + 1].x, k), y: lerp(pts[i].y, pts[i + 1].y, k) };
    }
    d -= lens[i];
  }
  return pts[pts.length - 1];
}
