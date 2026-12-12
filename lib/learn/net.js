// Small network facts the quests check answers against. Everything here is
// computed from live data, never hard-coded to one network.

import { networkInterfaces } from 'node:os';

export const ip4ToInt = (ip) => ip.split('.').reduce((a, b) => (a << 8) + Number(b), 0) >>> 0;
export const intToIp4 = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const isIp4 = (s) => /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(s) && s.split('.').every((x) => Number(x) <= 255);

export function cidrInfo(cidr) {
  if (!cidr) return null;
  const [ip, bits] = cidr.split('/');
  const b = Number(bits);
  const mask = b === 0 ? 0 : (0xffffffff << (32 - b)) >>> 0;
  const net = (ip4ToInt(ip) & mask) >>> 0;
  const bcast = (net | (~mask >>> 0)) >>> 0;
  return {
    bits: b,
    network: intToIp4(net),
    broadcast: intToIp4(bcast),
    netmask: intToIp4(mask),
    hosts: b >= 31 ? 2 ** (32 - b) : 2 ** (32 - b) - 2,
    contains: (x) => isIp4(x) && ((ip4ToInt(x) & mask) >>> 0) === net,
  };
}

const inRange = (ip, cidr) => cidrInfo(cidr).contains(ip);

// What kind of address is this? The answer key for "Whoami".
export const KINDS = {
  loopback: 'Loopback: this machine talking to itself',
  private: 'Private LAN range (RFC 1918)',
  shared: 'Shared 100.64.0.0/10 range (tailnet, or an ISP’s CGNAT)',
  linklocal: 'Link-local: only valid on one cable or Wi-Fi link',
  public: 'Public internet address',
};
export function addressKind(ip) {
  if (ip.includes(':')) {
    if (ip === '::1') return 'loopback';
    if (/^fe80:/i.test(ip)) return 'linklocal';
    if (/^f[cd]/i.test(ip)) return 'private';
    return 'public';
  }
  if (inRange(ip, '127.0.0.0/8')) return 'loopback';
  if (inRange(ip, '10.0.0.0/8') || inRange(ip, '172.16.0.0/12') || inRange(ip, '192.168.0.0/16')) return 'private';
  if (inRange(ip, '100.64.0.0/10')) return 'shared';
  if (inRange(ip, '169.254.0.0/16')) return 'linklocal';
  return 'public';
}

// The host's interfaces and their IPv4 addresses (plus IPv6 for the tailnet).
export function interfaces() {
  const out = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' && !(a.family === 'IPv6' && /^fd7a:115c:a1e0:/i.test(a.address))) continue;
      out.push({ iface: name, ip: a.address, cidr: a.cidr, kind: addressKind(a.address) });
    }
  }
  return out;
}

// What the interface name says about it.
export function ifaceRole(name) {
  if (name === 'lo') return 'loopback';
  if (/^tailscale/.test(name)) return 'tailnet';
  if (/^(docker|br-|veth|virbr|podman|cni)/.test(name)) return 'containers';
  if (/^(wl|wlan)/.test(name)) return 'wifi';
  if (/^(en|eth)/.test(name)) return 'wired';
  if (/^(tun|tap|wg|ppp)/.test(name)) return 'vpn';
  return 'other';
}

// `ip route get 1.1.1.1` → { via: '10.0.0.1' | null, dev: 'wlan0' }
export function parseRouteGet(text) {
  const via = text.match(/\bvia (\S+)/)?.[1] ?? null;
  const dev = text.match(/\bdev (\S+)/)?.[1] ?? null;
  return { via, dev };
}

// `tailscale ping` lines → [{ path: 'derp'|'direct'|'peer-relay', via, ms }]
export function parseTsPing(text) {
  const out = [];
  for (const m of text.matchAll(/pong from \S+ \([^)]+\) via (\S+(?: \S+)?) in ([\d.]+)ms/g)) {
    const via = m[1];
    const derp = via.match(/^DERP\((\w+)\)/);
    const relay = /peer-relay/i.test(via);
    out.push({ path: derp ? 'derp' : relay ? 'peer-relay' : 'direct', via: derp ? derp[1] : via, ms: Number(m[2]) });
  }
  return out;
}

// `ip neigh show to X` → 'REACHABLE' | 'STALE' | 'DELAY' | 'PROBE' | 'FAILED' | null
export function parseNeighState(text) {
  return text.match(/\b(REACHABLE|STALE|DELAY|PROBE|FAILED|INCOMPLETE|PERMANENT|NOARP)\b/)?.[1] ?? null;
}

// A MAC with the locally administered bit set: the second hex digit is 2, 6, A or E.
export const localMac = (mac) => /^.[26ae]/i.test(mac ?? '');

export const normalise = (s) => String(s ?? '').trim().toLowerCase().replace(/\.$/, '');
