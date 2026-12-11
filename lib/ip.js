export function ipToInt(ip) {
  return ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
}

export function intToIp(n) {
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
}

export function cidrOf(ip, prefix) {
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return `${intToIp(ipToInt(ip) & mask)}/${prefix}`;
}

export function inCidr(ip, cidr) {
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
  const [base, p] = cidr.split('/');
  const prefix = Number(p);
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipToInt(ip) & mask) === (ipToInt(base) & mask);
}

export function lastOctet(ip) {
  return Number(ip.split('.').pop());
}

// Strip the port from "1.2.3.4:41641" or "[2001:db8::1]:41641".
export function hostOf(addr) {
  if (!addr) return '';
  const v6 = addr.match(/^\[(.+)\]:\d+$/);
  if (v6) return v6[1];
  return addr.replace(/:\d+$/, '');
}

// Locally administered bit set: the device is using a private (randomized) MAC,
// which phones and tablets do by default.
export function isRandomMac(mac) {
  if (!mac) return false;
  return (parseInt(mac.slice(0, 2), 16) & 0b10) !== 0;
}
