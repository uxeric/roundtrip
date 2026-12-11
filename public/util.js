export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function ago(iso) {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 90) return '1 min ago';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 5400) return '1 hour ago';
  if (s < 86400) return `${Math.round(s / 3600)} hours ago`;
  if (s < 172800) return 'yesterday';
  if (s < 30 * 86400) return `${Math.round(s / 86400)} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function ms(v) {
  if (v == null) return '';
  if (v < 0.1) return `${(v * 1000).toFixed(0)} µs`;
  if (v < 10) return `${v.toFixed(1)} ms`;
  return `${Math.round(v)} ms`;
}

export function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

export function until(iso) {
  if (!iso) return null;
  const d = (Date.parse(iso) - Date.now()) / 86400000;
  if (d < 0) return 'expired';
  if (d < 1) return 'today';
  return `in ${Math.round(d)} days`;
}

const SERVICES = {
  '_ipp._tcp': 'Printing (IPP)', '_ipps._tcp': 'Secure printing (IPPS)', '_printer._tcp': 'Printing (LPD)',
  '_pdl-datastream._tcp': 'Raw printing', '_uscan._tcp': 'Scanning', '_uscans._tcp': 'Secure scanning',
  '_scanner._tcp': 'Scanning', '_http._tcp': 'Web page', '_https._tcp': 'Secure web page',
  '_hue._tcp': 'Hue bridge', '_hap._tcp': 'HomeKit', '_googlecast._tcp': 'Chromecast',
  '_airplay._tcp': 'AirPlay', '_raop._tcp': 'AirPlay audio', '_companion-link._tcp': 'Apple Continuity',
  '_smb._tcp': 'File sharing (SMB)', '_afpovertcp._tcp': 'File sharing (AFP)', '_nfs._tcp': 'File sharing (NFS)',
  '_ssh._tcp': 'SSH', '_sftp-ssh._tcp': 'SFTP', '_workstation._tcp': 'Workstation', '_rfb._tcp': 'Screen sharing',
  '_spotify-connect._tcp': 'Spotify Connect', '_sonos._tcp': 'Sonos', '_matter._tcp': 'Matter',
  '_device-info._tcp': 'Device info', '_cdm._tcp': 'HP cloud printing', '_esphomelib._tcp': 'ESPHome',
  '_home-assistant._tcp': 'Home Assistant', '_mqtt._tcp': 'MQTT', '_sleep-proxy._udp': 'Sleep proxy',
};
export const serviceName = (t) => SERVICES[t] ?? t.replace(/^_/, '').replace(/\._(tcp|udp)$/, '');

export const OS_NAMES = { linux: 'Linux', windows: 'Windows', macOS: 'macOS', iOS: 'iOS', android: 'Android', freebsd: 'FreeBSD', tvOS: 'tvOS' };
