// The page follows the Omarchy theme. Omarchy writes the active theme's
// palette to ~/.local/state/omarchy/current/theme/colors.toml; this turns it
// into the handful of roles the map uses, and notices when the theme changes.

import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const FILE = join(homedir(), '.local/state/omarchy/current/theme/colors.toml');

// The original amber scope, used when there's no Omarchy theme.
const FALLBACK = {
  mode: 'dark',
  background: '#1A0E08', darker_background: '#120904', lighter_background: '#24140B',
  muted: '#4A3010', dark_foreground: '#A06B1A', light_foreground: '#BE9650',
  foreground: '#FFB000', bright_foreground: '#FFE7B0', accent: '#FFB000',
  cyan: '#8FDCFF', blue: '#8FDCFF', red: '#FF5B2E', orange: '#FF5B2E',
};

function parseToml(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*"([^"]*)"/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const hex = (s) => {
  const m = /^#?([0-9a-f]{6})/i.exec(String(s ?? '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function hue([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return { h: 0, s: 0 };
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / max };
}
// How different two colours look, by hue (weighted by saturation) and brightness.
function distance(a, b) {
  const ha = hue(a), hb = hue(b);
  const dh = Math.min(Math.abs(ha.h - hb.h), 360 - Math.abs(ha.h - hb.h)) / 180;
  const dl = Math.abs(a.reduce((x, y) => x + y) - b.reduce((x, y) => x + y)) / 765;
  return dh * Math.min(ha.s, hb.s) + dl * 0.35;
}
// From the candidates the theme defines, the one that stands out most.
function farthest(candidates, from) {
  const vivid = candidates.filter((c) => c && hue(c).s >= 0.3);
  let best = null, score = -1;
  for (const c of vivid.length ? vivid : candidates) {
    if (!c) continue;
    const d = Math.min(...from.map((f) => distance(c, f)));
    if (d > score) { best = c; score = d; }
  }
  return best;
}

export function palette(colors) {
  const c = { ...FALLBACK, ...colors };
  const get = (k) => hex(c[k]);
  const light = c.mode === 'light';
  const bg = get('background');
  const fg = get('foreground') ?? (light ? [20, 20, 20] : [230, 230, 230]);
  const accent = get('accent') ?? fg;
  const roles = {
    void: bg,
    deep: get('darker_background') ?? mix(bg, light ? [255, 255, 255] : [0, 0, 0], 0.35),
    panel: get('lighter_background') ?? mix(bg, fg, 0.06),
    ambient: get('muted') ?? mix(bg, fg, 0.2),
    dim: get('dark_foreground') ?? mix(bg, fg, 0.55),
    soft: get('light_foreground') ?? mix(bg, fg, 0.75),
    phosphor: accent,
    hot: get('bright_foreground') ?? fg,
  };
  roles.mid = mix(roles.ambient, roles.dim, 0.45);
  // Exposed services and relayed paths need colours of their own that don't
  // read as the accent. Themes name their colours freely (a green theme may
  // make "red" green), so pick by how different they look.
  const names = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'magenta', 'bright_red', 'bright_cyan', 'bright_blue', 'bright_magenta'];
  const pool = names.map(get).filter(Boolean);
  roles.ice = farthest(pool, [accent, bg, roles.dim, roles.hot]);
  roles.trace = farthest(pool, [accent, roles.ice, bg, roles.dim]);
  return { mode: light ? 'light' : 'dark', roles };
}

// CSS custom properties: --name is the colour, --name-rgb is "r g b" for
// translucent uses such as rgb(var(--phosphor-rgb) / 0.2).
export function themeCss({ mode, roles }) {
  const vars = Object.entries(roles).map(([k, [r, g, b]]) => {
    const h = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    return `--${k}:${h};--${k}-rgb:${r} ${g} ${b};`;
  });
  return `:root{${vars.join('')}color-scheme:${mode};}`;
}

export class Theme {
  constructor() {
    this.current = palette({});
    this.mtime = 0;
  }

  // True when the palette changed since the last call.
  async refresh() {
    let s;
    try { s = await stat(FILE); } catch { return false; }
    if (s.mtimeMs === this.mtime) return false;
    this.mtime = s.mtimeMs;
    try {
      const next = palette(parseToml(await readFile(FILE, 'utf8')));
      const changed = JSON.stringify(next) !== JSON.stringify(this.current);
      this.current = next;
      return changed;
    } catch {
      return false;
    }
  }
}
