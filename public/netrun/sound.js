// Tiny synthesized UI sounds. Off by default; nothing plays until the person
// turns sound on (which also satisfies the browser's autoplay rule).

let ctx = null;
let master = null;
let enabled = localStorage.getItem('netrun-sound') === 'on';

function ensure() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.16;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export const sound = {
  get enabled() { return enabled; },
  set(on) {
    enabled = on;
    localStorage.setItem('netrun-sound', on ? 'on' : 'off');
    if (on) { ensure(); play('select'); }
  },
};

function tone(freq, { at = 0, dur = 0.08, type = 'sine', gain = 0.5, to = null, attack = 0.004 } = {}) {
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise({ at = 0, dur = 0.012, gain = 0.25, freq = 3200 } = {}) {
  const t0 = ctx.currentTime + at;
  const len = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

const SOUNDS = {
  // A short click and blip when you pick something.
  select: () => { noise({ dur: 0.01, gain: 0.3 }); tone(1320, { dur: 0.05, type: 'square', gain: 0.12, to: 990 }); },
  // Soft tick for hover.
  tick: () => noise({ dur: 0.006, gain: 0.12, freq: 5200 }),
  // Two rising notes: something new showed up.
  discover: () => { tone(660, { dur: 0.09, type: 'triangle', gain: 0.4 }); tone(990, { at: 0.08, dur: 0.14, type: 'triangle', gain: 0.4 }); },
  // Quick arpeggio for XP.
  xp: () => [880, 1108, 1320].forEach((f, i) => tone(f, { at: i * 0.045, dur: 0.07, type: 'square', gain: 0.08 })),
  // A risky port: low, detuned, cold.
  ice: () => { tone(196, { dur: 0.35, type: 'sawtooth', gain: 0.12 }); tone(207, { dur: 0.35, type: 'sawtooth', gain: 0.1 }); },
  // Achievement: chord plus a rising sweep.
  unlock: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.06, dur: 0.5, type: 'triangle', gain: 0.22 }));
    tone(200, { dur: 0.6, type: 'sine', gain: 0.25, to: 1600 });
  },
  // Something went away.
  lost: () => tone(520, { dur: 0.25, type: 'triangle', gain: 0.25, to: 260 }),
};

export function play(name) {
  if (!enabled || !SOUNDS[name]) return;
  try { ensure(); SOUNDS[name](); } catch {}
}
