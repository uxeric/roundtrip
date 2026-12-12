// Colours come from the Omarchy theme. The server puts the palette into the
// page as CSS custom properties (--phosphor, --phosphor-rgb, …) and sends a
// `theme` event when the theme changes. Canvas code reads the same roles here.

const ROLES = ['void', 'deep', 'panel', 'ambient', 'mid', 'dim', 'soft', 'phosphor', 'hot', 'ice', 'trace'];
const root = document.documentElement;

// COL.phosphor etc. are 'rgb(r, g, b)' strings, updated in place on a theme change.
export const COL = {};
const RGB = {};
export let light = false;

export function readTheme() {
  const cs = getComputedStyle(root);
  for (const k of ROLES) {
    const v = cs.getPropertyValue(`--${k}-rgb`).trim().split(/\s+/).map(Number);
    if (v.length === 3 && v.every(Number.isFinite)) RGB[k] = v;
    COL[k] = `rgb(${(RGB[k] ?? [128, 128, 128]).join(',')})`;
  }
  light = cs.colorScheme === 'light';
}

// A role at some opacity, for canvas strokes and fills.
export const col = (k, a = 1) => `rgba(${(RGB[k] ?? [128, 128, 128]).join(',')},${a})`;
// A role as [r, g, b], for pixel work.
export const rgbOf = (k) => RGB[k] ?? [128, 128, 128];

export function applyTheme({ css }) {
  let el = document.getElementById('theme');
  if (!el) { el = document.createElement('style'); el.id = 'theme'; document.head.append(el); }
  el.textContent = css;
  readTheme();
  dispatchEvent(new Event('themechange'));
}

readTheme();
