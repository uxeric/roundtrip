import { describePort } from './ports.js';
import { COL, col, rgbOf } from './theme.js';

// All 65,535 TCP ports of one device as a 256 × 256 field, one 2 × 2 block per
// port (port p sits at column p % 256, row p / 256). Ports the crawler hasn't
// reached are static; checked ports go dark; open ports burn amber, or ice
// blue when they're risky.

const SIZE = 512;
let stepOf = null; // Uint16Array: port -> crawl step (0 common, 1 top1000, 2+ sweep chunks)
let orderInStep = null; // position of the port inside its step, for partial progress

export async function loadPortsets() {
  const sets = await fetch('/api/portsets').then((r) => r.json());
  stepOf = new Uint16Array(65536).fill(0xffff);
  orderInStep = new Uint16Array(65536);
  sets.common.forEach((p, i) => { stepOf[p] = 0; orderInStep[p] = i; });
  sets.top1000.forEach((p, i) => { stepOf[p] = 1; orderInStep[p] = i; });
  let i = 0;
  for (let p = 1; p <= 65535; p++) {
    if (stepOf[p] !== 0xffff) continue;
    stepOf[p] = 2 + Math.floor(i / sets.chunk);
    orderInStep[p] = i % sets.chunk;
    i++;
  }
  sets.stepSize = (s) => (s === 0 ? sets.common.length : s === 1 ? sets.top1000.length : sets.chunk);
  return sets;
}

function doneStep(cov) {
  if (!cov) return 0;
  if (cov.phase === 'done') return 0xffff;
  if (cov.phase === 'common') return 0;
  if (cov.phase === 'top1000') return 1;
  return 2 + (cov.chunk ?? 0);
}

function activeStep(active) {
  if (!active || active.kind === 'recheck') return null;
  if (active.kind === 'common') return 0;
  if (active.kind === 'top1000') return 1;
  return null; // sweep: the step is the next undone one
}

// Deterministic per-cell static so the unexplored field doesn't crawl.
const noise = new Uint8Array(65536);
for (let p = 0; p < 65536; p++) {
  let h = (p * 2654435761) >>> 0;
  h ^= h >>> 15;
  noise[p] = h & 255;
}

export function drawPortspace(canvas, info, sets) {
  if (!stepOf || !sets) return;
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(SIZE, SIZE);
  const data = img.data;
  const cov = info.coverage;
  const covInfo = { phase: cov?.phase, chunk: sweepChunk(cov, sets) };
  const done = doneStep(covInfo);
  const act = cov?.active;
  const aStep = act ? (activeStep(act) ?? (act.kind === 'sweep' ? done : null)) : null;
  const aCut = aStep != null ? ((act.progress ?? 0) / 100) * sets.stepSize(aStep) : 0;

  const [deep, checked, queued, bg, amb] = ['deep', 'mid', 'soft', 'void', 'ambient'].map(rgbOf);
  for (let p = 0; p < 65536; p++) {
    const s = stepOf[p];
    let r, g, b;
    if (p === 0) [r, g, b] = deep;
    else if (s < done || (s === aStep && orderInStep[p] < aCut)) [r, g, b] = checked; // checked, closed
    else if (s === aStep) [r, g, b] = queued; // queued for this step
    else {
      // Unexplored: faint static between the background and the muted tone,
      // low amplitude so it reads as texture.
      const t = (noise[p] >> 5) / 7 * 0.35;
      r = Math.round(bg[0] + (amb[0] - bg[0]) * t); g = Math.round(bg[1] + (amb[1] - bg[1]) * t); b = Math.round(bg[2] + (amb[2] - bg[2]) * t);
    }
    const x = (p & 255) * 2, y = (p >> 8) * 2;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const o = ((y + dy) * SIZE + x + dx) * 4;
        data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  // Open ports: a bright core with a halo, so a single port is visible.
  for (const port of info.ports ?? []) {
    const ice = !!describePort(port).warn;
    const x = (port.port & 255) * 2 + 1, y = (port.port >> 8) * 2 + 1;
    ctx.save();
    ctx.shadowColor = ice ? col('ice', 0.9) : col('phosphor', 0.9);
    ctx.shadowBlur = 10;
    ctx.fillStyle = ice ? COL.ice : COL.phosphor;
    ctx.fillRect(x - 3, y - 3, 6, 6);
    ctx.restore();
    ctx.fillStyle = COL.hot;
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  for (const port of info.closedPorts ?? []) {
    const x = (port.port & 255) * 2 + 1, y = (port.port >> 8) * 2 + 1;
    ctx.strokeStyle = col('phosphor', 0.5);
    ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
  }
}

// The coverage object from the server carries `checked`, not the chunk index;
// recover the chunk from the count.
function sweepChunk(cov, sets) {
  if (!cov || cov.phase !== 'sweep') return 0;
  const before = sets.common.length + sets.top1000.length;
  return Math.max(0, Math.round((cov.checked - before) / sets.chunk));
}

export function portAt(canvas, evt) {
  const r = canvas.getBoundingClientRect();
  const col = Math.floor(((evt.clientX - r.left) / r.width) * 256);
  const row = Math.floor(((evt.clientY - r.top) / r.height) * 256);
  if (col < 0 || row < 0 || col > 255 || row > 255) return null;
  return row * 256 + col;
}

export function describeCell(port, info, sets) {
  if (!port || !sets) return '';
  const open = (info.ports ?? []).find((p) => p.port === port);
  if (open) {
    const d = describePort(open);
    return `Port ${port}: ${d.what}, open${d.warn ? ' and risky' : ''}`;
  }
  if ((info.closedPorts ?? []).some((p) => p.port === port)) return `Port ${port}: closed recently`;
  const cov = info.coverage;
  const done = doneStep({ phase: cov?.phase, chunk: sweepChunk(cov, sets) });
  return stepOf[port] < done ? `Port ${port}: closed` : `Port ${port}: not checked yet`;
}
