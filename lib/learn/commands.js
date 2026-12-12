// The only commands a quest can run. Each is read-only, takes at most one
// argument, and that argument must be an address already on the map (or a
// fixed public resolver). Output is shown raw so the learner reads it.

import { readFile } from 'node:fs/promises';
import { run } from '../run.js';
import { isIp4 } from './net.js';

const PUBLIC_PROBE = '1.1.1.1';

const COMMANDS = {
  'ip-addr': { show: () => 'ip -brief address', argv: () => ['ip', ['-brief', 'address']] },
  'ip-route': { show: () => 'ip route', argv: () => ['ip', ['route']] },
  'ip-route-get': { show: (a) => `ip route get ${a}`, argv: (a) => ['ip', ['route', 'get', a]], arg: true },
  'ip-neigh': { show: (a) => (a ? `ip neigh show to ${a}` : 'ip neigh show'), argv: (a) => ['ip', ['neigh', 'show', ...(a ? ['to', a] : [])]], arg: 'optional' },
  ping: { show: (a) => `ping -c 3 -W 1 ${a}`, argv: (a) => ['ping', ['-c', '3', '-W', '1', a]], arg: true },
  tracepath: { show: () => `tracepath -n -m 3 ${PUBLIC_PROBE}`, argv: () => ['tracepath', ['-n', '-m', '3', PUBLIC_PROBE]] },
  'neigh-time': { show: (a) => `cat /proc/sys/net/ipv4/neigh/${a}/base_reachable_time_ms`, file: (a) => `/proc/sys/net/ipv4/neigh/${a}/base_reachable_time_ms`, arg: 'iface' },
  'ts-netcheck': { show: () => 'tailscale netcheck', argv: () => ['tailscale', ['netcheck']], timeout: 40_000 },
  'ts-status': { show: () => 'tailscale status', argv: () => ['tailscale', ['status']] },
  'ts-ping': { show: (a) => `tailscale ping -c 10 ${a}`, argv: (a) => ['tailscale', ['ping', '-c', '10', '--timeout', '5s', a]], arg: true, timeout: 60_000 },
  'ts-whois': { show: (a) => `tailscale whois ${a}`, argv: (a) => ['tailscale', ['whois', a]], arg: true },
};

// Addresses a command may be pointed at: anything the map knows about.
function allowedTargets(snap) {
  const ips = new Set([PUBLIC_PROBE]);
  if (snap.host?.gateway) ips.add(snap.host.gateway);
  for (const d of snap.devices ?? []) if (d.ip) ips.add(d.ip);
  for (const p of [snap.tailnet?.self, ...(snap.tailnet?.peers ?? [])]) for (const ip of p?.ips ?? []) ips.add(ip);
  for (const n of snap.virtual?.docker ?? []) for (const c of n.containers) if (c.ip) ips.add(c.ip);
  return ips;
}

export function describeCommand(id, arg) {
  const c = COMMANDS[id];
  return c ? c.show(arg) : null;
}

export async function runCommand(id, arg, snap) {
  const c = COMMANDS[id];
  if (!c) throw new Error('Unknown command');
  if (c.arg === true && !arg) throw new Error('This command needs a target');
  if (c.arg === 'iface') {
    if (!/^[a-z0-9_.-]{1,15}$/i.test(arg ?? '')) throw new Error('Not an interface name');
    try { return { shown: c.show(arg), output: (await readFile(c.file(arg), 'utf8')).trim() }; } catch { return { shown: c.show(arg), output: '(not readable on this system)' }; }
  }
  if (arg && c.arg !== 'iface') {
    const ok = (isIp4(arg) || /^[0-9a-f:]+$/i.test(arg)) && allowedTargets(snap).has(arg);
    if (!ok) throw new Error('That address is not on your map');
  }
  const [cmd, args] = c.argv(arg);
  const r = await run(cmd, args, { timeout: c.timeout ?? 15_000 });
  if (r.missing) return { shown: c.show(arg), output: `${cmd} is not installed on this computer.` };
  const out = `${r.stdout}${r.stderr ? `\n${r.stderr}` : ''}`.trim();
  return { shown: c.show(arg), output: out.length > 8000 ? `${out.slice(0, 8000)}\n…` : out };
}
