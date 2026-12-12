// Draws assets/readme/hero.svg and divider.svg: node tools/readme-art.mjs assets/readme
// Colours are Roundtrip's own amber scope (lib/theme.js fallback).
import { writeFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2];
mkdirSync(out, { recursive: true });

const C = {
  tube: '#120904', bg: '#1A0E08', muted: '#4A3010', dim: '#A06B1A', soft: '#BE9650',
  amber: '#FFB000', hot: '#FFE7B0', relay: '#8FDCFF', exposed: '#FF5B2E',
};
const W = 1000, H = 580, cx = 500, cy = 292;
// Log scale: 0.1 ms → 60, 1 → 120, 10 → 180, 100 → 240.
const rOf = (ms) => 120 + 60 * Math.log10(ms);
const at = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return { x: +(cx + r * Math.sin(a)).toFixed(1), y: +(cy - r * Math.cos(a)).toFixed(1) };
};
const OFF = 266;

// Nodes, appear in order of round-trip time.
const nodes = [
  { id: 'postgres', ms: 0.05, a: 205, kind: 'box' },
  { id: 'vite', ms: 0.07, a: 255, kind: 'box' },
  { id: 'router', ms: 1.6, a: 148, kind: 'dev', label: 'router' },
  { id: 'tv', ms: 2.8, a: 338, kind: 'dev' },
  { id: 'hue', ms: 3.4, a: 228, kind: 'dev', label: 'hue bridge' },
  { id: 'nas', ms: 4.2, a: 42, kind: 'dev', exposed: true },
  { id: 'laptop', ms: 5.5, a: 98, kind: 'dev', halo: 'direct' },
  { id: 'phone', ms: 9, a: 292, kind: 'dev' },
  { id: 'Toronto', ms: 14, a: 262, kind: 'relay' },
  { id: 'New York', ms: 22, a: 176, kind: 'relay' },
  { id: 'work-pc', ms: 31, a: 196, kind: 'peer', halo: 'direct' },
  { id: 'Frankfurt', ms: 92, a: 62, kind: 'relay' },
  { id: 'pi', ms: 150, a: 74, kind: 'peer', halo: 'relayed', via: 'Frankfurt' },
];
for (const n of nodes) Object.assign(n, at(n.a, rOf(n.ms)));
const offline = { id: 'old-mac', ...at(124, OFF) };
const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

const t0 = 1.3; // reveal starts after the rings draw
const delay = (i) => (t0 + i * 0.16).toFixed(2);

let s = '';
const add = (x) => { s += x + '\n'; };

add(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Roundtrip's scope: devices placed by round-trip time on log rings, packets of light moving along links, a relayed tailnet peer bending through Frankfurt, and the crawler's beam on an exposed NAS.">`);
add(`<defs>
<style>
text{font-family:ui-monospace,'JetBrains Mono','SF Mono',Menlo,Consolas,monospace;font-size:13px}
.ring{fill:none;stroke:${C.muted};stroke-width:1.2;stroke-dasharray:1700;stroke-dashoffset:1700;animation:draw 1.2s cubic-bezier(.2,.7,.2,1) forwards}
.r2{animation-delay:.12s}.r3{animation-delay:.24s}.r4{animation-delay:.36s}.r5{animation-delay:.48s}
.fade{opacity:0;animation:in .5s ease-out forwards}
.ping{fill:none;stroke:${C.amber};stroke-width:1.5;opacity:0;transform-box:fill-box;transform-origin:center;animation:ping 1.1s ease-out forwards}
.beam{opacity:0;animation:in .4s ease-out 3.6s forwards,flicker 3s ease-in-out 4s infinite}
.prog{fill:none;stroke:${C.hot};stroke-width:2;stroke-linecap:round;stroke-dasharray:69 69;stroke-dashoffset:69;animation:prog 4.5s linear 3.8s infinite}
.pkt{opacity:0;animation:in .3s 3.4s forwards}
@keyframes draw{to{stroke-dashoffset:0}}
@keyframes in{to{opacity:1}}
@keyframes ping{0%{opacity:.9;transform:scale(.4)}100%{opacity:0;transform:scale(2.6)}}
@keyframes prog{to{stroke-dashoffset:0}}
@keyframes flicker{50%{opacity:.6}}
@media (prefers-reduced-motion:reduce){
 .ring,.fade,.beam,.pkt{animation:none;opacity:1;stroke-dashoffset:0}
 .ping,.pkt{display:none}
 .prog{animation:none;stroke-dashoffset:24}
}
</style>
<radialGradient id="tube" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="${C.bg}"/><stop offset="1" stop-color="${C.tube}"/></radialGradient>
<radialGradient id="dot"><stop offset="0" stop-color="${C.hot}"/><stop offset=".4" stop-color="${C.amber}"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></radialGradient>
<radialGradient id="dotc"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="${C.relay}"/><stop offset="1" stop-color="${C.relay}" stop-opacity="0"/></radialGradient>
<filter id="bloom" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="frost" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>
<pattern id="scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="#000" opacity=".22"/></pattern>
</defs>`);

add(`<rect width="${W}" height="${H}" rx="14" fill="url(#tube)"/>`);

// Compass ticks every 10°, N at the top.
let ticks = '';
for (let d = 0; d < 360; d += 10) {
  const p = at(d, OFF + 8), q = at(d, OFF + (d % 90 ? 13 : 18));
  ticks += `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`;
}
add(`<g class="fade" style="animation-delay:.6s" stroke="${C.muted}" stroke-width="1.2">${ticks}</g>`);
const n = at(0, OFF + 30);
add(`<text class="fade" style="animation-delay:.7s" x="${n.x}" y="${n.y + 4}" fill="${C.soft}" text-anchor="middle" font-weight="700">N</text>`);

// RTT rings and their labels.
[[0.1, 'r1'], [1, 'r2'], [10, 'r3'], [100, 'r4']].forEach(([ms, k]) => {
  const r = rOf(ms);
  add(`<circle class="ring ${k}" cx="${cx}" cy="${cy}" r="${r}" transform="rotate(-90 ${cx} ${cy})"/>`);
  const p = at(-34, r + 3);
  add(`<text class="fade" style="animation-delay:1.1s" x="${p.x}" y="${p.y}" fill="${C.dim}" text-anchor="end" font-size="11">${ms} ms</text>`);
});
add(`<circle class="ring r5" cx="${cx}" cy="${cy}" r="${OFF}" style="stroke-dasharray:2 7;stroke-dashoffset:0;opacity:0;animation:in .8s ease-out .9s forwards"/>`);

// Links.
let links = '';
nodes.forEach((n, i) => {
  if (n.kind === 'relay') return;
  if (n.via) {
    const v = byId[n.via];
    links += `<path class="fade" style="animation-delay:${delay(i)}" d="M${cx} ${cy} L${v.x} ${v.y} L${n.x} ${n.y}" fill="none" stroke="${C.relay}" stroke-width="1.2" stroke-dasharray="5 5" opacity=".75"/>`;
  } else {
    links += `<line class="fade" style="animation-delay:${delay(i)}" x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}" stroke="${C.muted}" stroke-width="1.3"/>`;
  }
});
add(`<g>${links}</g>`);

// Crawler beam on the exposed NAS, with the progress arc.
const nas = byId.nas;
add(`<g class="beam"><line x1="${cx}" y1="${cy}" x2="${nas.x}" y2="${nas.y}" stroke="${C.hot}" stroke-width="2" filter="url(#bloom)" opacity=".85"/></g>`);
add(`<circle class="prog" cx="${nas.x}" cy="${nas.y}" r="11" transform="rotate(-90 ${nas.x} ${nas.y})"/>`);

// Nodes.
const labelFor = (n) => n.label ?? n.id;
nodes.forEach((n, i) => {
  const d = delay(i);
  const gap = n.exposed ? 18 : 14;
  const lx = n.x + (n.x >= cx ? gap : -gap), anchor = n.x >= cx ? 'start' : 'end';
  let g = '';
  if (n.kind === 'relay') {
    g += `<rect x="${n.x - 5}" y="${n.y - 5}" width="10" height="10" transform="rotate(45 ${n.x} ${n.y})" fill="none" stroke="${C.relay}" stroke-width="1.5"/>`;
    g += `<text x="${lx}" y="${n.y + 4}" fill="${C.relay}" opacity=".85" text-anchor="${anchor}">${n.id}</text>`;
  } else {
    if (n.exposed) g += `<circle cx="${n.x}" cy="${n.y}" r="12" fill="${C.exposed}" opacity=".45" filter="url(#frost)"/><circle cx="${n.x}" cy="${n.y}" r="8.5" fill="none" stroke="${C.exposed}" stroke-width="1.8"/>`;
    if (n.halo) g += `<circle cx="${n.x}" cy="${n.y}" r="9" fill="none" stroke="${n.halo === 'relayed' ? C.relay : C.amber}" stroke-width="1.4"${n.halo === 'relayed' ? ' stroke-dasharray="3 3"' : ''}/>`;
    const r = n.kind === 'box' ? 3 : 4.5;
    const fill = n.exposed ? C.exposed : n.kind === 'box' ? C.soft : C.amber;
    g += n.kind === 'box'
      ? `<rect x="${n.x - r}" y="${n.y - r}" width="${r * 2}" height="${r * 2}" fill="${fill}"/>`
      : `<circle cx="${n.x}" cy="${n.y}" r="${r}" fill="${fill}" filter="url(#bloom)"/>`;
    const col = n.exposed ? C.exposed : n.kind === 'box' ? C.dim : C.soft;
    g += `<text x="${lx}" y="${n.y + 4}" fill="${col}" text-anchor="${anchor}"${n.kind === 'box' ? ' font-size="11"' : ''}>${labelFor(n)}</text>`;
  }
  add(`<g class="fade" style="animation-delay:${d}">${g}</g>`);
  if (n.kind !== 'box') add(`<circle class="ping" style="animation-delay:${d}s" cx="${n.x}" cy="${n.y}" r="9"/>`);
});

// Offline machine on the dotted ring.
add(`<g class="fade" style="animation-delay:3.2s"><circle cx="${offline.x}" cy="${offline.y}" r="4" fill="none" stroke="${C.dim}" stroke-width="1.3" stroke-dasharray="2 2"/><text x="${offline.x + 12}" y="${offline.y + 4}" fill="${C.dim}" text-anchor="start">${offline.id}</text></g>`);

// You.
add(`<g filter="url(#bloom)"><circle cx="${cx}" cy="${cy}" r="7" fill="${C.hot}"/><circle cx="${cx}" cy="${cy}" r="12" fill="none" stroke="${C.amber}" stroke-width="1.5"/></g>`);
add(`<text x="${cx}" y="${cy + 30}" fill="${C.hot}" text-anchor="middle">you</text>`);

// Packets: light outward is sent, inward is received. Speed follows RTT.
const pkts = [
  ['router', 'out', 1.6, 0], ['router', 'in', 1.6, 0.8], ['router', 'out', 1.6, 0.5],
  ['nas', 'out', 1.4, 0.2], ['nas', 'in', 1.4, 0.9],
  ['laptop', 'in', 1.5, 0.3], ['phone', 'out', 2.0, 1.1],
  ['work-pc', 'out', 2.4, 0.6], ['work-pc', 'in', 2.4, 1.8],
  ['pi', 'out', 3.4, 0], ['pi', 'in', 3.4, 1.7],
];
let pk = '';
for (const [id, dir, dur, off] of pkts) {
  const t = byId[id];
  const pts = t.via ? [{ x: cx, y: cy }, byId[t.via], t] : [{ x: cx, y: cy }, t];
  if (dir === 'in') pts.reverse();
  const path = 'M' + pts.map((p) => `${p.x} ${p.y}`).join(' L');
  const grad = t.via ? 'dotc' : 'dot';
  pk += `<circle r="5" fill="url(#${grad})"><animateMotion dur="${dur}s" begin="${(3.4 + off).toFixed(2)}s" repeatCount="indefinite" path="${path}"/></circle>`;
}
add(`<g class="pkt" filter="url(#bloom)">${pk}</g>`);

// Readouts.
add(`<g class="fade" style="animation-delay:4s">
<text x="28" y="${H - 50}" fill="${C.dim}">distance from you is round-trip time</text>
<text x="28" y="${H - 30}" fill="${C.dim}">moving light is measured traffic</text>
<text x="${W - 28}" y="${H - 50}" fill="${C.exposed}" text-anchor="end">nas  23/tcp  telnet, risky</text>
<text x="${W - 28}" y="${H - 30}" fill="${C.relay}" text-anchor="end">pi  relayed via Frankfurt, 150 ms</text>
</g>`);
add(`<text x="28" y="38" fill="${C.soft}" font-size="15" font-weight="700">roundtrip</text>`);
add(`<text x="28" y="58" fill="${C.dim}" font-size="11">127.0.0.1:29417</text>`);

add(`<rect width="${W}" height="${H}" rx="14" fill="url(#scan)" pointer-events="none"/>`);
add(`<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="14" fill="none" stroke="${C.muted}"/>`);
add('</svg>');
writeFileSync(`${out}/hero.svg`, s);

// Divider: a pulse goes out and comes back, a round trip.
writeFileSync(`${out}/divider.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="14" viewBox="0 0 1000 14" preserveAspectRatio="none" role="img" aria-label="">
<defs>
<style>.pulse{animation:trip 5s cubic-bezier(.45,0,.55,1) infinite alternate}@keyframes trip{from{transform:translateX(-60px)}to{transform:translateX(1000px)}}@media (prefers-reduced-motion:reduce){.pulse{animation:none;opacity:0}}</style>
<linearGradient id="line" x1="0" x2="1"><stop offset="0" stop-color="${C.amber}" stop-opacity="0"/><stop offset=".15" stop-color="${C.amber}" stop-opacity=".7"/><stop offset=".85" stop-color="${C.amber}" stop-opacity=".7"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></linearGradient>
<linearGradient id="spark" x1="0" x2="1"><stop offset="0" stop-color="${C.amber}" stop-opacity="0"/><stop offset=".5" stop-color="${C.hot}"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></linearGradient>
<filter id="glow" x="-10%" y="-200%" width="120%" height="500%"><feGaussianBlur stdDeviation="2.2"/></filter>
</defs>
<rect x="0" y="5.5" width="1000" height="3" fill="url(#line)" opacity=".45" filter="url(#glow)"/>
<rect x="0" y="6.5" width="1000" height="1" fill="url(#line)"/>
<rect x="0" y="3" width="60" height="8" fill="url(#spark)" filter="url(#glow)" class="pulse"/>
<rect x="0" y="5.5" width="60" height="3" fill="url(#spark)" class="pulse"/>
</svg>
`);
console.log('ok');
