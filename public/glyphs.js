// Line glyphs drawn in a 16×16 box centred on 0,0. Stroke is currentColor.
const G = {
  self: `<circle r="3.6"/><path d="M0-8v3.2M0 8V4.8M-8 0h3.2M8 0H4.8"/>`,
  router: `<rect x="-6.5" y="-0.5" width="13" height="5.5" rx="1.2"/><path d="M-4-.5-5.5-6.5M4-.5 5.5-6.5"/><circle cx="-3.4" cy="2.3" r=".5" fill="currentColor"/><circle cx="-1" cy="2.3" r=".5" fill="currentColor"/>`,
  computer: `<rect x="-6.5" y="-5.5" width="13" height="8.5" rx="1"/><path d="M0 3v3M-3.5 6.2h7"/>`,
  phone: `<rect x="-3.8" y="-6.8" width="7.6" height="13.6" rx="1.8"/><path d="M-1.2 4.4h2.4"/>`,
  tablet: `<rect x="-5.2" y="-6.8" width="10.4" height="13.6" rx="1.6"/><path d="M-1.2 4.4h2.4"/>`,
  printer: `<rect x="-6.5" y="-2" width="13" height="6" rx="1.2"/><path d="M-3.6-2v-4.3h7.2V-2M-3.6 4v2.6h7.2V4"/>`,
  hub: `<path d="M-2.4 3.6c0-2-2.8-3-2.8-6.2a5.2 5.2 0 0 1 10.4 0c0 3.2-2.8 4.2-2.8 6.2zM-2 5.6h4M-1.2 7.4h2.4"/>`,
  media: `<rect x="-7" y="-5.2" width="14" height="9.2" rx="1.2"/><path d="M-3.5 6.6h7"/>`,
  speaker: `<rect x="-4.6" y="-7" width="9.2" height="14" rx="2.2"/><circle cy="2" r="2.4"/><circle cy="-3.8" r=".9"/>`,
  iot: `<rect x="-4" y="-4" width="8" height="8" rx="1"/><path d="M-2-4v-2.6M2-4v-2.6M-2 4v2.6M2 4v2.6M-4-2h-2.6M-4 2h-2.6M4-2h2.6M4 2h2.6"/>`,
  nas: `<rect x="-5" y="-7" width="10" height="14" rx="1.2"/><path d="M-3-3.6h6M-3-.6h6"/><circle cy="4" r=".9" fill="currentColor"/>`,
  server: `<rect x="-6.5" y="-6.5" width="13" height="5.4" rx="1"/><rect x="-6.5" y="1.1" width="13" height="5.4" rx="1"/><circle cx="-4" cy="-3.8" r=".6" fill="currentColor"/><circle cx="-4" cy="3.8" r=".6" fill="currentColor"/>`,
  camera: `<circle cy="-1.4" r="4.8"/><circle cy="-1.4" r="1.8"/><path d="M-3.4 6.4h6.8M0 3.4v3"/>`,
  network: `<path d="M-6.6-1.4a9.4 9.4 0 0 1 13.2 0M-4.1 1.4a5.8 5.8 0 0 1 8.2 0M-1.7 4.1a2.4 2.4 0 0 1 3.4 0"/><circle cy="6.2" r=".7" fill="currentColor"/>`,
  console: `<rect x="-7.2" y="-3.8" width="14.4" height="8.4" rx="4.2"/><path d="M-3.8-1.6v3.6M-5.6.2h3.6"/><circle cx="3.2" cy="-.6" r=".7" fill="currentColor"/><circle cx="4.8" cy="1.2" r=".7" fill="currentColor"/>`,
  apple: `<rect x="-6.5" y="-5.5" width="13" height="8.5" rx="1"/><path d="M0 3v3M-3.5 6.2h7"/>`,
  unknown: `<circle r="5.6" stroke-dasharray="2 2.2"/><circle r="1.1" fill="currentColor"/>`,
  containers: `<rect x="-6" y="-5.5" width="5.2" height="5.2" rx=".6"/><rect x=".8" y="-5.5" width="5.2" height="5.2" rx=".6"/><rect x="-2.6" y=".9" width="5.2" height="5.2" rx=".6"/>`,
  container: `<rect x="-4" y="-4" width="8" height="8" rx=".8"/>`,
  vpn: `<rect x="-5" y="-1.4" width="10" height="7.6" rx="1.2"/><path d="M-3-1.4v-2.2a3 3 0 0 1 6 0v2.2"/>`,
};

export function glyph(type, size = 16) {
  const body = G[type] ?? G.unknown;
  const s = size / 16;
  return `<g class="glyph" transform="scale(${s})" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}

export function glyphSvg(type, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="-9 -9 18 18" aria-hidden="true">${glyph(type)}</svg>`;
}

export const TYPE_NAMES = {
  self: 'This computer', router: 'Router', computer: 'Computer', phone: 'Phone or tablet',
  tablet: 'Tablet', printer: 'Printer', hub: 'Smart-home hub', media: 'TV or streaming device',
  speaker: 'Speaker', iot: 'Smart-home device', nas: 'Network storage', server: 'Server',
  camera: 'Camera', network: 'Network gear', console: 'Game console', apple: 'Apple device',
  unknown: 'Unidentified device',
};
