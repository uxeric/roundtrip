import { promises as dns } from 'node:dns';
import { spawn } from 'node:child_process';
import { run, runJSON, mapLimit } from './run.js';
import { cidrOf, hostOf } from './ip.js';

// ---------- Interfaces ------------------------------------------------------

function ifaceKind(name, isDefault) {
  if (isDefault) return 'lan';
  if (name === 'tailscale0') return 'tailscale';
  if (name === 'docker0' || name.startsWith('br-')) return 'docker';
  if (name.startsWith('veth')) return 'veth';
  if (/^(proton|wg|tun|tap|nordlynx|mullvad|ipv6leak)/.test(name)) return 'vpn';
  if (/^(en|eth|wl)/.test(name)) return 'physical';
  return 'other';
}

export async function interfaces() {
  const [addrs, routes] = await Promise.all([
    runJSON('ip', ['-j', 'addr']),
    runJSON('ip', ['-j', '-4', 'route', 'show', 'default']),
  ]);
  const def = (routes ?? []).find((r) => r.prefsrc) ?? (routes ?? [])[0];
  const list = (addrs ?? [])
    .filter((a) => a.ifname !== 'lo')
    .map((a) => {
      const v4 = (a.addr_info ?? []).find((x) => x.family === 'inet');
      const isDefault = def?.dev === a.ifname;
      return {
        name: a.ifname,
        kind: ifaceKind(a.ifname, isDefault),
        up: a.operstate === 'UP' || a.operstate === 'UNKNOWN',
        mac: a.address,
        ip: v4?.local ?? null,
        prefix: v4?.prefixlen ?? null,
        cidr: v4 ? cidrOf(v4.local, v4.prefixlen) : null,
        ip6: (a.addr_info ?? []).filter((x) => x.family === 'inet6' && x.scope === 'global').map((x) => x.local),
      };
    });
  const lan = list.find((i) => i.kind === 'lan') ?? null;
  return { list, lan, gateway: def?.gateway ?? null };
}

// ---------- LAN discovery ---------------------------------------------------

// Unprivileged ping sweep. As a side effect the kernel ARPs every address, so
// reading the neighbor table afterwards tells us who is really there.
export async function sweep(cidr) {
  const r = await run('nmap', ['-sn', '-n', '-T4', '--max-retries', '1', '-oX', '-', cidr], { timeout: 60_000 });
  if (r.missing) return { available: false, up: new Set() };
  const up = new Set();
  for (const host of r.stdout.split('<host ')) {
    if (!/<status state="up"/.test(host)) continue;
    const m = host.match(/addr="([\d.]+)" addrtype="ipv4"/);
    if (m) up.add(m[1]);
  }
  return { available: true, up };
}

const PRESENT = new Set(['REACHABLE', 'DELAY', 'PROBE', 'PERMANENT']);

// IPv6 neighbors, so a tailnet peer reached over IPv6 can still be matched
// to the LAN device it runs on.
export async function neighbors6(dev) {
  const list = (await runJSON('ip', ['-j', '-6', 'neigh', 'show', 'dev', dev])) ?? [];
  return new Map(list.filter((n) => n.lladdr).map((n) => [n.dst, n.lladdr.toLowerCase()]));
}

export async function neighbors(dev) {
  const list = (await runJSON('ip', ['-j', '-4', 'neigh', 'show', 'dev', dev])) ?? [];
  return list
    .filter((n) => n.lladdr)
    .map((n) => ({ ip: n.dst, mac: n.lladdr.toLowerCase(), present: n.state.some((s) => PRESENT.has(s)) }));
}

function unescapeAvahi(s) {
  return s.replace(/\\(\d{3})/g, (_, d) => String.fromCharCode(Number(d))).replace(/\\(.)/g, '$1');
}

// Everything advertising itself over mDNS/DNS-SD, grouped by IPv4 address.
export async function mdns() {
  const r = await run('avahi-browse', ['-a', '-r', '-t', '-p', '-k'], { timeout: 8_000 });
  const byHost = new Map();
  for (const line of r.stdout.split('\n')) {
    if (!line.startsWith('=')) continue;
    const [, , proto, name, type, , hostname, address, port, txt] = line.split(';');
    const host = byHost.get(hostname) ?? { hostname, ipv4: null, names: new Set(), services: new Map() };
    if (proto === 'IPv4') host.ipv4 = address;
    host.names.add(unescapeAvahi(name));
    host.services.set(type, { type, port: Number(port), txt: (txt ?? '').slice(0, 300) });
    byHost.set(hostname, host);
  }
  const byIp = new Map();
  for (const h of byHost.values()) {
    if (!h.ipv4) continue;
    byIp.set(h.ipv4, {
      hostname: h.hostname,
      names: [...h.names],
      services: [...h.services.values()],
    });
  }
  return byIp;
}

export async function reverseDns(ips) {
  const out = new Map();
  await mapLimit(ips, 16, async (ip) => {
    try {
      const names = await Promise.race([
        dns.reverse(ip),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
      ]);
      if (names?.length) out.set(ip, names[0].replace(/\.$/, ''));
    } catch {}
  });
  return out;
}

// Probe TCP ports on one host with an unprivileged connect scan.
//   ports:    nmap -p spec ("1-1024,3000") or 'all'
//   maxRate:  probes per second ceiling (the background crawler stays gentle)
//   minRate:  floor, for scans you're waiting on
//   services: also ask each open port what software answers (-sV)
export function portScan(ip, { ports, maxRate, minRate, services = false, light = true, onProgress, timeout = 10 * 60_000 } = {}) {
  const args = ['-sT', '-Pn', '-n', '--max-retries', '1', '--stats-every', '3s', '-oX', '-'];
  args.push('-p', ports === 'all' ? '-' : ports);
  if (maxRate) args.push('--max-rate', String(maxRate));
  if (minRate) args.push('--min-rate', String(minRate), '-T4');
  if (services) args.push('-sV', ...(light ? ['--version-light'] : []));
  if (ip.includes(':')) args.push('-6');
  args.push(ip);
  let child;
  const done = new Promise((resolve) => {
    let out = '';
    try {
      child = spawn('nmap', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return resolve({ error: 'nmap is not installed' });
    }
    const timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    child.on('error', () => { clearTimeout(timer); resolve({ error: 'nmap is not installed' }); });
    child.stdout.on('data', (chunk) => {
      out += chunk;
      // <taskprogress task="Connect Scan" percent="41.20" .../>
      const all = [...String(chunk).matchAll(/<taskprogress task="([^"]+)"[^>]*percent="([\d.]+)"/g)];
      const last = all.at(-1);
      if (last) onProgress?.({ task: last[1], percent: Number(last[2]) });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return resolve({ cancelled: true });
      if (!/<\/nmaprun>/.test(out)) return resolve({ error: 'nmap stopped early' });
      resolve({ ports: parsePorts(out) });
    });
  });
  return { done, cancel: () => child?.kill('SIGTERM') };
}

function parsePorts(xml) {
  const ports = [];
  for (const block of xml.split('<port ').slice(1)) {
    const head = block.match(/^protocol="(\w+)" portid="(\d+)"/);
    if (!head || !/<state state="open"/.test(block)) continue;
    const svc = (block.match(/<service ([^>]*?)\/?>/) ?? [])[1] ?? '';
    const a = Object.fromEntries([...svc.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    ports.push({
      port: Number(head[2]),
      proto: head[1],
      service: a.name ?? null,
      product: [a.product, a.version].filter(Boolean).join(' ') || null,
      extra: a.extrainfo ?? null,
      tls: a.tunnel === 'ssl' || /https|ssl/.test(a.name ?? ''),
      guessed: a.method === 'table', // nmap only knows the port's usual service
    });
  }
  return ports;
}

// ICMP round trip in ms, or null if the host didn't answer.
export async function ping(ip) {
  const r = await run('ping', ['-c', '1', '-W', '1', '-n', ip], { timeout: 3_000 });
  const m = r.stdout.match(/time[=<]([\d.]+) ms/);
  return m ? Number(m[1]) : null;
}

// ---------- Docker ----------------------------------------------------------

export async function docker() {
  const ls = await run('docker', ['network', 'ls', '-q', '--filter', 'driver=bridge'], { timeout: 5_000 });
  if (!ls.ok) return null;
  const ids = ls.stdout.split('\n').filter(Boolean);
  if (!ids.length) return { networks: [] };
  const inspected = (await runJSON('docker', ['network', 'inspect', ...ids], { timeout: 8_000 })) ?? [];
  const networks = inspected.map((n) => ({
    id: n.Id.slice(0, 12),
    name: n.Name,
    iface: n.Options?.['com.docker.network.bridge.name'] ?? (n.Name === 'bridge' ? 'docker0' : `br-${n.Id.slice(0, 12)}`),
    subnet: n.IPAM?.Config?.[0]?.Subnet ?? null,
    project: n.Labels?.['com.docker.compose.project'] ?? null,
    containers: Object.values(n.Containers ?? {}).map((c) => ({
      name: c.Name,
      ip: (c.IPv4Address ?? '').split('/')[0] || null,
      mac: c.MacAddress || null,
    })),
  }));
  return { networks };
}

// ---------- Tailscale -------------------------------------------------------

export async function tailscaleStatus() {
  const s = await runJSON('tailscale', ['status', '--json'], { timeout: 10_000 });
  if (!s) return null;
  const users = s.User ?? {};
  const node = (p, self = false) => ({
    id: p.ID,
    self,
    hostName: p.HostName,
    dnsName: (p.DNSName ?? '').replace(/\.$/, ''),
    os: p.OS,
    ips: p.TailscaleIPs ?? [],
    online: self ? s.BackendState === 'Running' : !!p.Online,
    active: !!p.Active,
    relay: p.Relay || null,
    curAddr: p.CurAddr || null,
    endpointHost: hostOf(p.CurAddr),
    exitNode: !!p.ExitNode,
    exitNodeOption: !!p.ExitNodeOption,
    routes: (p.PrimaryRoutes ?? []).filter((r) => r !== '0.0.0.0/0' && r !== '::/0'),
    tags: p.Tags ?? [],
    user: users[p.UserID]?.DisplayName ?? users[p.UserID]?.LoginName ?? null,
    lastSeen: p.LastSeen && !p.LastSeen.startsWith('0001') ? p.LastSeen : null,
    lastHandshake: p.LastHandshake && !p.LastHandshake.startsWith('0001') ? p.LastHandshake : null,
    rx: p.RxBytes ?? 0,
    tx: p.TxBytes ?? 0,
    keyExpiry: p.KeyExpiry ?? null,
    created: p.Created ?? null,
  });
  return {
    state: s.BackendState,
    version: s.Version,
    tailnet: s.CurrentTailnet?.Name ?? null,
    magicDNS: s.CurrentTailnet?.MagicDNSSuffix ?? s.MagicDNSSuffix ?? null,
    health: s.Health ?? [],
    self: node(s.Self, true),
    peers: Object.values(s.Peer ?? {}).map((p) => node(p)),
  };
}

// "pong from laptop (100.101.102.103) via 192.168.1.20:41641 in 2ms"
// "pong from desktop (100.x) via DERP(fra) in 41ms"
export async function tailscalePing(target) {
  const r = await run('tailscale', ['ping', '-c', '1', '--timeout', '5s', target], { timeout: 8_000 });
  const m = r.stdout.match(/pong from \S+ \([^)]+\) via (\S+) in ([\d.]+)ms/);
  if (!m) return null;
  const via = m[1];
  const derp = via.match(/^DERP\((\w+)\)$/);
  return { ms: Number(m[2]), path: derp ? 'derp' : 'direct', via: derp ? derp[1] : via };
}

export async function netcheck() {
  const n = await runJSON('tailscale', ['netcheck', '--format=json'], { timeout: 30_000 });
  if (!n) return null;
  const ms = (v) => Math.round(v / 1e6);
  return {
    preferredDERP: n.PreferredDERP,
    udp: n.UDP,
    ipv6: n.IPv6,
    mappingVariesByDestIP: n.MappingVariesByDestIP,
    upnp: n.UPnP, pmp: n.PMP, pcp: n.PCP,
    globalV4: n.GlobalV4 ?? null,
    latency: Object.fromEntries(Object.entries(n.RegionLatency ?? {}).map(([k, v]) => [k, ms(v)])),
  };
}

let derpCache = null;
export async function derpMap() {
  if (derpCache) return derpCache;
  try {
    const res = await fetch('https://login.tailscale.com/derpmap/default', { signal: AbortSignal.timeout(8_000) });
    const d = await res.json();
    derpCache = Object.values(d.Regions).map((r) => ({
      id: r.RegionID, code: r.RegionCode, name: r.RegionName, lat: r.Latitude, lon: r.Longitude,
    }));
  } catch {
    return [];
  }
  return derpCache;
}
