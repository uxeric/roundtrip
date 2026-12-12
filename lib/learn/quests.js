// The quests: arcs 1, 2, 5 and 6 of the learning plan
// (reports/Home network and Tailscale learning plan.md). Every answer is
// computed from the live network when the step is reached.

import { info, mc, value, point, predict, classify, explain, report, state, later } from './steps.js';
import { cidrInfo, addressKind, KINDS, ifaceRole, parseRouteGet, parseTsPing, parseNeighState, localMac, isIp4, ip4ToInt } from './net.js';

// ------------------------------------------------------------ helpers ----

const devId = (d) => (d.self ? 'self' : `lan:${d.key}`);
const peerNode = (p) => (p.lanKey ? `lan:${p.lanKey}` : `ts:${p.id}`);
const others = (s) => s.devices.filter((d) => !d.self);
const onlineLan = (s) => others(s).filter((d) => d.online);
const gateway = (s) => s.devices.find((d) => d.ip && d.ip === s.host.gateway) ?? null;
const peersOnline = (s) => (s.tailnet?.peers ?? []).filter((p) => p.online);
const v4 = (p) => p.ips?.find((x) => isIp4(x));
const homeRelay = (s) => s.derp.find((r) => r.preferred) ?? null;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 90 ? `${Math.round(s)} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 3600)} hours`;
};
const km = (a, b) => {
  const R = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const relayName = (s, code) => s.derp.find((r) => r.code === code)?.name ?? code;
// A full-tunnel VPN (not Tailscale) that has taken over internet traffic.
const vpnUp = (s) => (s.virtual?.vpns ?? []).find((v) => v.up && v.ip) ?? null;
const pathOf = (p) => (!p.online ? 'off' : p.ping?.path === 'derp' || (!p.curAddr && p.relay) ? 'relay' : 'direct');
const hasTailnet = (env) => (env.snap.tailnet?.state === 'Running' ? null : 'Tailscale isn’t running on this computer.');

// ------------------------------------------------------------ concepts ----

export const CONCEPTS = {
  ranges: 'Address ranges',
  subnet: 'Subnets',
  routing: 'Routing',
  gateway: 'The gateway',
  'public-ip': 'Private and public addresses',
  arp: 'ARP and the neighbour table',
  'ping-presence': 'Ping is not presence',
  'mac-random': 'Private MAC addresses',
  dhcp: 'DHCP leases',
  latency: 'What drives latency',
  traffic: 'Where traffic flows',
  identify: 'Identifying devices',
  'ts-addresses': 'Tailnet addresses',
  'shared-range': 'One range, two meanings',
  mesh: 'Mesh, not hub',
  identity: 'Device identity and keys',
  handshake: 'Handshakes',
  endpoints: 'Endpoints and roaming',
  'nat-types': 'Easy and hard NAT',
  'derp-home': 'Your home relay',
  'derp-upgrade': 'Relay first, then direct',
  paths: 'Direct and relayed paths',
  'derp-privacy': 'What a relay can see',
  'nat-odds': 'Hole-punching odds',
  'double-nat': 'Double NAT',
  'port-mapping': 'Port mapping',
};

// --------------------------------------------------------------- arc 1 ----

const whoami = {
  id: 'whoami', arc: 1, title: 'Whoami', tier: 'observe', requires: [],
  blurb: 'Every address your computer has, and what kind each one is.',
  steps: [
    info('look', (env) => ({
      text: `Your computer has several network interfaces, and each can hold an address. Run the command and read the list: the first column is the interface, the last is its address with its prefix length (like /${env.snap.host.cidr?.split('/')[1] ?? '24'}).`,
      cmd: { id: 'ip-addr' },
    })),
    classify('sort', 'ranges', (env) => {
      const seen = new Set();
      const items = env.ifaces.filter((a) => isIp4(a.ip) && !seen.has(a.ip) && seen.add(a.ip)).slice(0, 6).map((a) => ({
        id: a.ip, text: `${a.ip} on ${a.iface}`, answer: a.kind,
        why: a.kind === 'shared' ? 'It’s in 100.64.0.0/10. On tailscale0 that means a tailnet address.' : a.kind === 'private' && ifaceRole(a.iface) === 'containers' ? 'Docker also uses private ranges for its bridge networks.' : '',
      }));
      return {
        prompt: 'Sort each of your addresses by the kind of range it’s in.',
        choices: Object.entries(KINDS).map(([id, text]) => ({ id, text })),
        items,
        why: 'Each range has a job. Private ranges are reused in every home, so they never travel on the internet.',
      };
    }),
    mc('website', 'public-ip', (env) => ({
      prompt: `Your computer’s LAN address is ${env.snap.host.ip}. When you visit a website, which address does the website see?`,
      options: [
        { id: 'router', correct: true, text: 'Your router’s public address', why: `${env.snap.host.ip} is private, so the router rewrites it to its own public address on the way out (that’s NAT).` },
        { id: 'lan', text: `${env.snap.host.ip}, the address your computer has`, why: 'Private addresses are not routed on the internet: thousands of homes use the same ones.' },
        { id: 'both', text: 'Both, one inside the other', why: 'Plain NAT doesn’t keep the inside address anywhere in the packet.' },
      ],
    })),
  ],
};

const fence = {
  id: 'fence', arc: 1, title: 'Fence line', tier: 'observe', requires: ['whoami'],
  blurb: 'What your subnet is, and which addresses count as local.',
  steps: [
    info('worked', (env) => {
      const c = cidrInfo(env.snap.host.cidr);
      return {
        text: `A prefix length says how many leading bits name the network. Worked example: 192.168.1.57/24. The first 24 bits (192.168.1) are the network, so the network address is 192.168.1.0, the broadcast address is 192.168.1.255, and the 254 addresses between are for devices.\n\nYour network is ${env.snap.host.cidr}, a /${c.bits}. Its netmask is ${c.netmask}.`,
      };
    }),
    value('netaddr', 'subnet', (env) => {
      const c = cidrInfo(env.snap.host.cidr);
      return { prompt: `What is the network address of ${env.snap.host.cidr}?`, placeholder: 'e.g. 192.168.1.0', answers: [c.network], why: `With /${c.bits}, keep the first ${c.bits} bits of ${env.snap.host.ip} and zero the rest: ${c.network}.` };
    }),
    value('hosts', 'subnet', (env) => {
      const c = cidrInfo(env.snap.host.cidr);
      return { prompt: `How many usable device addresses does a /${c.bits} have?`, placeholder: 'a number', answers: [String(c.hosts)], why: `2^${32 - c.bits} = ${2 ** (32 - c.bits)} addresses, minus the network and broadcast addresses: ${c.hosts}.` };
    }),
    predict('routes', 'routing', (env) => {
      const s = env.snap;
      const lanDev = onlineLan(s).find((d) => d.ip && d.ip !== s.host.gateway && !d.peerId) ?? onlineLan(s)[0];
      const peer = peersOnline(s).find((p) => !p.lanKey && v4(p));
      const ctr = s.virtual?.docker?.flatMap((n) => n.containers).find((c) => c.ip);
      const items = [
        lanDev && { id: lanDev.ip, text: `${lanDev.ip} (${lanDev.label})` },
        { id: '1.1.1.1', text: '1.1.1.1 (a public DNS server)' },
        peer && { id: v4(peer), text: `${v4(peer)} (${peer.label} on your tailnet)` },
        ctr && { id: ctr.ip, text: `${ctr.ip} (container ${ctr.name})` },
      ].filter(Boolean);
      return {
        prompt: 'For each destination, where does your computer send the packet first? Decide, then Roundtrip asks the kernel with ip route get.',
        options: [], items,
        choices: [
          { id: 'lan', text: 'Straight to it on the LAN' },
          { id: 'router', text: 'To the router' },
          { id: 'other', text: 'Into another interface (tunnel or container bridge)' },
        ],
        cmd: true,
      };
    }, async (answer, ex, env) => {
      const lines = [];
      let right = 0;
      let vpnDev = null;
      const outs = [];
      for (const it of ex.items) {
        const r = await env.run('ip-route-get', it.id);
        outs.push(`$ ${r.shown}\n${r.output}`);
        const { via, dev } = parseRouteGet(r.output);
        const actual = via ? 'router' : dev === env.snap.host.iface ? 'lan' : 'other';
        if (it.id === '1.1.1.1' && actual === 'other') vpnDev = dev;
        if (answer[it.id] === actual) right++;
        lines.push(`${answer[it.id] === actual ? '✓' : '✗'} ${it.text}: ${actual === 'router' ? `via ${via}, your router` : actual === 'lan' ? `straight out ${dev}, no router` : `into ${dev}`}`);
      }
      return {
        correct: right === ex.items.length,
        text: `${right} of ${ex.items.length} predicted right.\n${lines.join('\n')}\nThe kernel picks the most specific matching route. Your subnet is directly connected, tunnels and bridges have their own routes, and everything else matches the default route to the router.${vpnDev ? ` Here a VPN on ${vpnDev} has added its own routing table, so internet traffic goes into the tunnel first; the tunnel’s packets then leave through your router.` : ''}`,
        output: outs.join('\n\n'),
      };
    }),
  ],
};

const router = {
  id: 'router', arc: 1, title: 'Find the router', tier: 'observe', requires: ['fence'],
  blurb: 'Pick out the gateway from three independent clues.',
  needs: (env) => (gateway(env.snap) ? null : 'Roundtrip hasn’t seen your router answer yet.'),
  steps: [
    info('clues', (env) => ({
      text: 'Three clues point to the router. The routing table has a “default via” line naming it. Its address is often the first or last in the range. And its maker is usually a router or ISP equipment company. Run the routing table and find the first clue.',
      cmd: { id: 'ip-route' },
    })),
    point('click', 'gateway', (env) => {
      const g = gateway(env.snap);
      return { prompt: 'Click your router on the map.', targets: [devId(g)], why: `The default route says “default via ${g.ip}”, and ${g.ip} is ${g.label}${g.vendor ? `, made by ${g.vendor}` : ''}.` };
    }),
    info('hops', (env) => {
      const v = vpnUp(env.snap);
      return {
        text: v
          ? `tracepath lists each hop toward 1.1.1.1. Your VPN (${v.name}) is up, so the first hop will be the VPN’s server inside the tunnel, not your router: the router only sees encrypted packets to the VPN. Run it and look.`
          : 'tracepath lists each hop toward 1.1.1.1. The first hop should be the device you just picked.',
        cmd: { id: 'tracepath' },
      };
    }),
    mc('why', 'gateway', (env) => ({
      prompt: 'Why does a packet to 1.1.1.1 go to the router first?',
      options: [
        { id: 'default', correct: true, text: `1.1.1.1 isn’t in ${env.snap.host.cidr}, so it matches the default route, which points at the router`, why: `Anything outside your subnet, with no more specific route, goes to the default gateway.${vpnUp(env.snap) ? ' (With your VPN up, its own table catches internet traffic first and the router carries the tunnel.)' : ''}` },
        { id: 'fast', text: 'The router is the fastest device on the network', why: 'Speed plays no part in choosing a route.' },
        { id: 'dns', text: 'DNS told your computer to send it there', why: 'DNS turns names into addresses; it doesn’t decide where packets go next.' },
      ],
    })),
  ],
};

const publicface = {
  id: 'publicface', arc: 1, title: 'Public face', tier: 'observe', requires: ['whoami'],
  blurb: 'Compare your router’s internet address with what the outside world sees.',
  steps: [
    info('sides', (env) => ({
      text: `Your router has two sides. The LAN side is ${env.snap.host.gateway ?? 'its local address'}. The WAN side faces your internet provider and has its own address. Open the router’s admin page (usually http://${env.snap.host.gateway ?? '192.168.1.1'}/) and look under Status, Internet or WAN.`,
    })),
    report('wan', 'public-ip', () => ({ prompt: 'Type the WAN (internet) IPv4 address the router shows. If you can’t get into the router, type “skip”.', placeholder: 'e.g. 203.0.113.7' }), (a, ex, env) => {
      const seen = env.snap.netcheck?.globalV4?.split(':')[0] ?? null;
      if (/^skip$/i.test(a)) return { correct: true, unverified: true, text: `Skipped. For reference, Tailscale sees you from outside as ${seen ?? 'unknown'}.` };
      if (!isIp4(a)) return { invalid: 'That doesn’t look like an IPv4 address.' };
      env.data.wanIp = a;
      const kind = addressKind(a);
      let text;
      if (kind === 'shared') text = `${a} is in 100.64.0.0/10: your provider uses carrier-grade NAT, so there’s a second NAT beyond your router.`;
      else if (kind === 'private') text = `${a} is a private address, so another router sits between yours and the internet (double NAT).`;
      else if (seen && a === seen) text = `${a} matches what Tailscale sees from outside. Your router holds your public address directly.`;
      else text = `${a} is public${seen ? `, but Tailscale sees ${seen}. Addresses can change, or there’s more NAT upstream` : ''}.`;
      return { correct: true, text: `${text} (Reported by you; Roundtrip can’t read the router.)` };
    }),
    explain('nat', 'public-ip', (env) => ({
      prompt: `Why does a website see a different address from ${env.snap.host.ip}?`,
      model: `${env.snap.host.ip} is in a private range that every home reuses, so it can’t be routed on the internet. The router does network address translation: it swaps the private address for its one public address on the way out and remembers the mapping so replies come back to the right device.`,
      rubric: ['Says private addresses aren’t routed on the internet', 'Names the router’s translation (NAT)', 'Says the whole home shares one public address'],
    })),
  ],
};

const boundary = {
  id: 'boundary', arc: 1, title: 'Draw the boundary', tier: 'observe', capstone: true, requires: ['fence', 'router'],
  blurb: 'Capstone: explain what stays local and what goes to the router.',
  recognition: { id: 'boundary-keeper', name: 'Boundary keeper', text: 'Explained how your computer decides what stays local and what goes to the router.' },
  steps: [
    explain('why', 'routing', (env) => {
      const printer = onlineLan(env.snap).find((d) => d.type === 'printer') ?? onlineLan(env.snap).find((d) => d.ip !== env.snap.host.gateway);
      return {
        prompt: `Explain why a packet to 1.1.1.1 leaves through the router at ${env.snap.host.gateway}, while a packet to ${printer ? `${printer.label} at ${printer.ip}` : 'a device on your LAN'} doesn’t.`,
        model: `The kernel compares the destination with its routes and uses the most specific match. ${env.snap.host.cidr} is directly connected, so ${printer?.ip ?? 'a LAN address'} is delivered straight on the link (after an ARP lookup for its MAC). 1.1.1.1 matches nothing but the default route, so it goes to the gateway, which forwards it toward the internet.`,
        rubric: ['Compares the destination with the subnet (prefix match)', 'Says the subnet is directly connected, so local delivery needs no router', 'Says everything else follows the default route to the gateway'],
      };
    }),
  ],
};

// --------------------------------------------------------------- arc 2 ----

const rollcall = {
  id: 'rollcall', arc: 2, title: 'Roll call', tier: 'observe', requires: ['router'],
  blurb: 'Watch the neighbour table remember and forget.',
  needs: (env) => (gateway(env.snap) ? null : 'Roundtrip hasn’t seen your router answer yet.'),
  steps: [
    info('arp', () => ({
      text: 'To deliver a packet on the LAN, your computer needs the device’s hardware (MAC) address. It asks with ARP (“who has 10.0.0.1?”) and keeps the answers in the neighbour table. Each entry has a state: REACHABLE means recently confirmed, STALE means it might be out of date.',
      cmd: { id: 'ip-neigh' },
    })),
    predict('timer', 'arp', () => ({
      prompt: 'After a device answers, about how long does Linux keep its entry REACHABLE before marking it STALE?',
      options: [{ id: 'short', text: 'About 30 seconds' }, { id: 'medium', text: 'About 10 minutes' }, { id: 'forever', text: 'Until the device leaves the network' }],
    }), async (answer, ex, env) => {
      const r = await env.run('neigh-time', env.snap.host.iface);
      const msv = Number(r.output);
      const actual = !Number.isFinite(msv) ? 'short' : msv <= 120_000 ? 'short' : msv <= 3_600_000 ? 'medium' : 'forever';
      return {
        correct: answer === actual,
        text: `Your kernel’s base reachable time is ${Number.isFinite(msv) ? `${msv / 1000} seconds` : 'unreadable here'}. Each entry gets a random time between half and one and a half times that, then turns STALE. STALE entries are kept and rechecked only when used, so a device can sit in the table after it has gone.`,
        output: `$ ${r.shown}\n${r.output}`,
      };
    }),
    state('watch', 'arp', (env, ctx) => {
      // Something nobody else is talking to: the router never goes stale
      // because all your internet traffic keeps confirming it.
      const busy = new Set([env.snap.host.gateway, env.snap.crawler?.current?.ip].filter(Boolean));
      // Pinging triggers ARP even if the device ignores the ping itself.
      const quiet = onlineLan(env.snap).filter((d) => d.ip && !busy.has(d.ip) && !d.peerId);
      const order = ['printer', 'hub', 'iot', 'speaker', 'media', 'camera'];
      const rank = (x) => (x.rtt == null ? 100 : 0) + ((order.indexOf(x.type) + 99) % 99);
      const d = quiet.sort((x, y) => rank(x) - rank(y))[0];
      if (!d) return null;
      ctx.watch = { id: devId(d), label: d.label };
      return { prompt: `Ping ${d.label} (${d.ip}) to refresh its entry, then press Check every ten seconds or so until it goes from REACHABLE to STALE. (Your router would never go stale: your internet traffic keeps confirming it.)`, cmd: { id: 'ping', arg: d.ip }, ip: d.ip, highlight: [devId(d)] };
    }, async (ex, env, ctx) => {
      const r = await env.run('ip-neigh', ex.ip);
      const st = parseNeighState(r.output);
      const now = Date.now();
      if (st === 'REACHABLE' || st === 'DELAY' || st === 'PROBE') {
        ctx.reachableAt ??= now;
        return { correct: false, waiting: true, text: `${st} now. Keep checking.`, output: `$ ${r.shown}\n${r.output}` };
      }
      if (st === 'STALE' && ctx.reachableAt) {
        return { correct: true, text: `STALE after about ${Math.round((now - ctx.reachableAt) / 1000)} seconds of watching. The entry is still there; Linux will check it again the next time it’s needed.`, output: `$ ${r.shown}\n${r.output}` };
      }
      return { correct: false, waiting: true, text: `It’s ${st ?? 'not in the table'} right now. Press Run to ping it first, then Check.`, output: `$ ${r.shown}\n${r.output}` };
    }),
  ],
};

const silent = {
  id: 'silent', arc: 2, title: 'Silent but present', tier: 'observe', requires: ['rollcall'],
  blurb: 'A device that ignores ping is not necessarily off.',
  needs: (env) => (onlineLan(env.snap).some((d) => d.rtt == null && d.ip) ? null : 'Every online device answers ping right now. This quest needs one that doesn’t.'),
  steps: [
    predict('ping', 'ping-presence', (env, ctx) => {
      const d = pick(onlineLan(env.snap).filter((x) => x.rtt == null && x.ip));
      ctx.device = { id: devId(d), ip: d.ip, label: d.label };
      return { prompt: `Will ${d.label} (${d.ip}) answer a ping?`, options: [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }], highlight: [devId(d)] };
    }, async (answer, ex, env, ctx) => {
      const r = await env.run('ping', ctx.device.ip);
      const got = Number(r.output.match(/(\d+) received/)?.[1] ?? 0);
      const actual = got > 0 ? 'yes' : 'no';
      return { correct: answer === actual, text: actual === 'no' ? `No replies from ${ctx.device.label}. Yet it’s on the map as online.` : `It answered this time (${got} of 3). Devices that sleep or filter ping are inconsistent.`, output: `$ ${r.shown}\n${r.output}`, highlight: [ctx.device.id] };
    }),
    mc('how', 'ping-presence', (env, ctx) => ({
      prompt: `So how does Roundtrip know ${ctx.device?.label ?? 'it'} is there?`,
      highlight: ctx.device ? [ctx.device.id] : [],
      options: [
        { id: 'arp', correct: true, text: 'It answered ARP, which a device has to do to use the LAN at all', why: 'A host can drop ping, but it can’t ignore ARP and still receive packets. That’s why scanners use ARP on a local network.' },
        { id: 'router', text: 'The router told Roundtrip about it', why: 'Roundtrip never reads the router; it only listens and asks on the LAN itself.' },
        { id: 'ghost', text: 'It’s probably off, and the entry is left over', why: 'Leftover entries turn STALE and drop off the map; this one was confirmed recently.' },
      ],
    })),
  ],
};

const masks = {
  id: 'masks', arc: 2, title: 'Masks', tier: 'observe', requires: ['rollcall'],
  blurb: 'Spot devices that made up their own MAC address.',
  needs: (env) => (others(env.snap).some((d) => d.randomMac || localMac(d.mac)) ? null : 'No device on your LAN uses a made-up MAC address right now.'),
  overlay: 'macflags',
  steps: [
    info('bit', () => ({
      text: 'A MAC address is six bytes. One bit in the first byte says whether the maker assigned it or the device made it up (“locally administered”). When it’s set, the second hex digit is 2, 6, A or E: for example 3a:… or 9e:…. Phones and some laptops make one up per Wi-Fi network for privacy, so the maker lookup tells you nothing.',
    })),
    point('find', 'mac-random', (env) => {
      const list = others(env.snap).filter((d) => d.randomMac || localMac(d.mac));
      return {
        prompt: 'Click a device whose MAC address was made up by the device itself. Point at a node to read its MAC.',
        targets: list.map(devId),
        why: `${list.map((d) => `${d.label} is ${d.mac}`).slice(0, 3).join('; ')}. Second hex digit 2, 6, A or E.`,
      };
    }),
    mc('means', 'mac-random', () => ({
      prompt: 'What does a made-up MAC address tell you about a device?',
      options: [
        { id: 'clue', correct: true, text: 'It’s probably a phone, tablet or laptop with privacy addressing on, but it’s a clue, not proof', why: 'Virtual machines and containers also use locally administered addresses.' },
        { id: 'intruder', text: 'Someone is hiding on your network', why: 'Every modern phone does this by default; it’s a privacy feature.' },
        { id: 'new', text: 'It’s a new device that hasn’t been seen before', why: 'A phone can rotate its address, so one device can look like several, but a made-up address alone doesn’t mean new.' },
      ],
    })),
  ],
};

const lease = {
  id: 'lease', arc: 2, title: 'Lease detective', tier: 'observe', requires: ['rollcall'],
  blurb: 'Predict whether an address will hold until tomorrow.',
  steps: [
    mc('dhcp', 'dhcp', (env) => ({
      prompt: `Where did this computer get ${env.snap.host.ip}?`,
      options: [
        { id: 'dhcp', correct: true, text: 'The router handed it out with DHCP, as a lease that expires', why: 'Your router runs a DHCP server. Leases are renewed before they expire, usually keeping the same address.' },
        { id: 'random', text: 'The computer picked a free one at random', why: 'Only link-local addresses (169.254.x.x) are self-picked, as a fallback when DHCP fails.' },
        { id: 'tailscale', text: 'Tailscale assigned it', why: 'Tailscale assigns the 100.x address on tailscale0, not your LAN address.' },
      ],
    })),
    later('tomorrow', 'dhcp', (env, ctx) => {
      const cands = onlineLan(env.snap).filter((d) => d.ip && d.ip !== env.snap.host.gateway);
      const d = cands.find((x) => x.randomMac) ?? cands[0];
      if (!d) return null;
      ctx.device = { key: d.key, ip: d.ip, label: d.label, random: !!d.randomMac };
      return { prompt: `Will ${d.label} still have ${d.ip} tomorrow?`, options: [{ id: 'yes', text: 'Yes, same address' }, { id: 'no', text: 'No, it will change' }], lockedText: `Locked in. Roundtrip will look for ${d.label} again after ${new Date(Date.now() + 20 * 3600e3).toLocaleString('en-US', { weekday: 'long', hour: 'numeric' })}.` };
    }, (answer, ex, env, ctx, lockedAt) => {
      if (Date.now() - lockedAt < 20 * 3600e3) return null;
      const d = env.snap.devices.find((x) => x.key === ctx.device.key);
      if (!d || !d.online) return null;
      const actual = d.ip === ctx.device.ip ? 'yes' : 'no';
      return { correct: answer === actual, text: actual === 'yes' ? `${d.label} is still at ${d.ip}. Its lease was renewed with the same address, or the router reserves it.` : `${d.label} moved from ${ctx.device.ip} to ${d.ip}. Its lease ran out or the router reassigned it.`, highlight: [devId(d)] };
    }),
    explain('why', 'dhcp', () => ({
      prompt: 'Why might a phone’s address change while a printer’s stays the same?',
      model: 'Addresses come from DHCP as leases. A device that renews in time usually keeps its address, and a reservation pins one to a MAC. A phone that makes up a new MAC per network, or rotates it, looks like a new device to the router, so it gets a new lease and often a new address.',
      rubric: ['Mentions leases that expire and renew', 'Mentions reservations tied to a MAC', 'Connects a changing MAC to getting a new address'],
    })),
  ],
};

const ladder = {
  id: 'ladder', arc: 2, title: 'Latency ladder', tier: 'observe', requires: ['rollcall'],
  blurb: 'Rank devices by how fast they answer, then explain the slow one.',
  needs: (env) => (onlineLan(env.snap).filter((d) => d.rtt != null).length >= 3 ? null : 'Needs three devices that answer ping.'),
  steps: [
    predict('slowest', 'latency', (env, ctx) => {
      const live = onlineLan(env.snap).filter((d) => d.rtt != null);
      const g = live.find((d) => d.ip === env.snap.host.gateway);
      const phone = live.find((d) => d.randomMac || d.type === 'phone');
      const chosen = [...new Set([g, phone, ...live.sort(() => Math.random() - 0.5)].filter(Boolean))].slice(0, 3);
      ctx.ids = chosen.map((d) => d.key);
      return { prompt: 'Which of these will answer slowest on the next sweep?', options: chosen.map((d) => ({ id: d.key, text: `${d.label} (${d.ip})` })), highlight: chosen.map(devId) };
    }, (answer, ex, env, ctx) => {
      const list = ctx.ids.map((k) => env.snap.devices.find((d) => d.key === k)).filter((d) => d?.rtt != null).sort((a, b) => b.rtt - a.rtt);
      const actual = list[0]?.key;
      return { correct: answer === actual, text: `Measured: ${list.map((d) => `${d.label} ${d.rtt.toFixed(1)} ms`).join(', ')}. Distance on a home network adds microseconds; what you see is mostly radio and sleep.`, highlight: list.map(devId) };
    }),
    mc('sleep', 'latency', () => ({
      prompt: 'An idle phone often answers in 50–300 ms while a wired device answers in 1 ms. Why?',
      options: [
        { id: 'psm', correct: true, text: 'Wi-Fi power saving: the access point holds packets until the phone wakes to collect them', why: 'Phones sleep their radio between beacons to save battery. Wake it (open a video) and its latency drops.' },
        { id: 'distance', text: 'The phone is further from the router', why: 'Radio covers a house in nanoseconds; distance only matters through signal quality.' },
        { id: 'cpu', text: 'Phones have slow processors', why: 'Answering a ping takes microseconds of CPU on any phone.' },
      ],
    })),
  ],
};

const talking = {
  id: 'talking', arc: 2, title: 'Who’s talking', tier: 'observe', requires: ['router'],
  blurb: 'Predict which link lights up when you start a download.',
  steps: [
    predict('lock', 'traffic', (env, ctx) => {
      const s = env.snap;
      const g = gateway(s);
      const peer = peersOnline(s).find((p) => !p.lanKey);
      const printer = onlineLan(s).find((d) => d.type === 'printer') ?? onlineLan(s).find((d) => d !== g);
      const opts = [g && { id: devId(g), text: g.label === 'Router' ? 'The router' : `The router (${g.label})` }, printer && { id: devId(printer), text: printer.label }, peer && { id: peerNode(peer), text: `${peer.label} on your tailnet` }].filter(Boolean);
      ctx.options = opts;
      return { prompt: 'In the next step you’ll start a video or a big download on this computer. Which link will carry most of it?', options: opts, highlight: opts.map((o) => o.id) };
    }, (answer, ex, env, ctx) => {
      ctx.prediction = answer;
      return { correct: true, text: 'Locked in. Now make some traffic.' };
    }),
    state('go', 'traffic', () => ({ prompt: 'Start a video, a download or a large file copy, then press Check while it’s running.' }), (ex, env, ctx) => {
      const links = Object.entries(env.traffic?.links ?? {}).map(([k, l]) => ({ k, rate: l.up + l.down })).sort((a, b) => b.rate - a.rate);
      const top = links[0];
      if (!top || top.rate < 100_000) return { correct: false, waiting: true, text: 'Nothing big is moving yet (under 100 kB/s on every link). Start something and check again.' };
      const dev = top.k.startsWith('dev:') ? env.snap.devices.find((d) => d.key === top.k.slice(4)) : null;
      const peer = top.k.startsWith('ts:') ? env.snap.tailnet?.peers.find((p) => `ts:${p.id}` === top.k) : null;
      const id = dev ? devId(dev) : peer ? peerNode(peer) : top.k;
      const name = dev ? (dev.ip === env.snap.host.gateway ? 'the router' : dev.label) : peer ? `${peer.label} on your tailnet` : top.k.replace(/^ctr:/, 'container ');
      const hit = id === ctx.prediction;
      return {
        correct: true,
        text: `${hit ? 'Your prediction held.' : 'Not the link you predicted.'} The busiest link is ${name}, at ${(top.rate / 1e6).toFixed(1)} MB/s. Anything from the internet passes through the router, so the router’s link carries it; a copy to another machine at home goes straight to that machine.`,
        highlight: [id],
      };
    }),
  ],
};

const cartographer = {
  id: 'cartographer', arc: 2, title: 'Cartographer', tier: 'observe', capstone: true, requires: ['masks', 'ladder'],
  blurb: 'Capstone: label devices with two kinds of evidence each.',
  recognition: { id: 'cartographer', name: 'Cartographer', text: 'Identified devices on your LAN from at least two independent clues each.' },
  steps: [
    {
      id: 'evidence', concept: 'identify', format: 'evidence', review: false,
      make(env, ctx) {
        const evidence = (d) => ({
          vendor: !!d.vendor, random: !!(d.randomMac || localMac(d.mac)), mdns: !!(d.mdnsName || d.services?.length),
          ports: !!d.ports?.length, rtt: d.rtt != null, name: !!(d.hostname || d.mdnsName),
        });
        const pool = onlineLan(env.snap).sort((a, b) => (a.type === 'unknown' ? -1 : 0) - (b.type === 'unknown' ? -1 : 0)).slice(0, 3);
        if (pool.length < 2) return null;
        const items = pool.map((d) => ({ id: d.key, node: devId(d), text: `${d.label} (${d.ip})`, has: evidence(d) }));
        ctx.items = items;
        return {
          view: {
            format: 'evidence',
            prompt: 'For each device, say what it is and tick the clues you used. Each needs at least two kinds of clue that the map really shows for it. Open its dossier to look.',
            items: items.map((i) => ({ id: i.id, text: i.text, node: i.node })),
            types: ['router', 'computer', 'phone', 'tablet', 'printer', 'media', 'speaker', 'hub', 'iot', 'camera', 'nas', 'console', 'network'],
            clues: [['vendor', 'Maker from the MAC'], ['random', 'Made-up MAC'], ['mdns', 'What it announces (mDNS)'], ['ports', 'Open ports'], ['rtt', 'Round-trip time'], ['name', 'Its own name']],
          },
          expected: { items },
        };
      },
      check(answer, ex) {
        const lines = [];
        let ok = true;
        for (const it of ex.items) {
          const a = answer?.[it.id];
          if (!a?.type) return { invalid: 'Pick a type for every device.' };
          const used = Object.keys(it.has).filter((k) => a.clues?.includes(k));
          const real = used.filter((k) => it.has[k]);
          const fake = used.filter((k) => !it.has[k]);
          if (real.length < 2 || fake.length) ok = false;
          lines.push(`${real.length >= 2 && !fake.length ? '✓' : '✗'} ${it.text}: ${a.type}${fake.length ? `. The map has no ${fake.join(' or ')} clue for it.` : real.length < 2 ? '. Needs two clues the map shows.' : ''}`);
        }
        return { correct: ok, text: lines.join('\n'), note: ok ? { prompt: 'Device labels', text: ex.items.map((it) => `${it.text}: ${answer[it.id].type} (${answer[it.id].clues.join(', ')})`).join('\n') } : null };
      },
    },
  ],
};

// --------------------------------------------------------------- arc 5 ----

const twoaddr = {
  id: 'twoaddr', arc: 5, title: 'Two addresses each', tier: 'observe', requires: ['whoami'],
  blurb: 'Read your tailnet addresses and names.',
  needs: hasTailnet,
  steps: [
    value('v4', 'ts-addresses', (env) => ({
      prompt: 'What is this computer’s tailnet IPv4 address? Run the command if you need to look.',
      cmd: { id: 'ts-status' }, placeholder: '100.x.y.z', answers: [v4(env.snap.tailnet.self)],
      why: `Every tailnet machine gets a stable 100.x address and an fd7a:115c:a1e0:: IPv6 address. Yours stay the same wherever this computer goes.`,
    })),
    value('suffix', 'ts-addresses', (env) => ({
      prompt: 'What is your tailnet’s DNS name? It ends in .ts.net.', placeholder: 'tailXXXX.ts.net', answers: [env.snap.tailnet.magicDNS],
      why: `MagicDNS gives each machine a name under ${env.snap.tailnet.magicDNS}, like ${env.snap.tailnet.self.dnsName}.`,
    })),
    point('both', 'ts-addresses', (env) => {
      const both = others(env.snap).filter((d) => d.peerId);
      if (!both.length) return null;
      return { prompt: 'Click a machine that is on both your LAN and your tailnet.', targets: [...both.map(devId), 'self'], why: `${both.map((d) => d.label).join(', ')} ${both.length === 1 ? 'has' : 'have'} a LAN address and a tailnet address. So does this computer. Roundtrip draws each such machine once, with a halo for the tailnet link.` };
    }),
  ],
};

const samerange = {
  id: 'samerange', arc: 5, title: 'Same range, two meanings', tier: 'observe', requires: ['twoaddr'],
  blurb: '100.64.0.0/10 on a tailnet versus at your ISP.',
  needs: (env) => hasTailnet(env) ?? (peersOnline(env.snap).some((p) => v4(p)) ? null : 'No other tailnet machine is online.'),
  steps: [
    mc('where', 'shared-range', (env, ctx) => {
      const p = peersOnline(env.snap).find((x) => v4(x));
      return {
        prompt: `${v4(p)} is ${p.label}’s tailnet address. From where can you reach it?`, highlight: [peerNode(p)],
        options: [
          { id: 'tailnet', correct: true, text: 'Only from machines on your tailnet', why: 'It’s in 100.64.0.0/10, a range set aside for providers’ internal use and never routed on the public internet. Tailscale routes it inside your tailnet.' },
          { id: 'internet', text: 'From anywhere on the internet', why: '100.64.0.0/10 is not public address space.' },
          { id: 'lan', text: 'From any device on your LAN', why: 'A LAN device without Tailscale has no route for 100.x addresses; it would send them to the router, which drops or misroutes them.' },
        ],
      };
    }),
    explain('why', 'shared-range', () => ({
      prompt: 'Why did Tailscale pick 100.64.0.0/10 for tailnet addresses, and when could that clash?',
      model: 'It’s shared address space (RFC 6598) meant for carrier-grade NAT, so it’s not used on the public internet and rarely used inside homes, which keeps clashes with LAN ranges unlikely. The clash case is an ISP that uses CGNAT in the same range: the router’s WAN address can then be a 100.64/10 address too.',
      rubric: ['Says it isn’t used on the public internet', 'Says it rarely clashes with home LAN ranges', 'Names ISP carrier-grade NAT as the possible clash'],
    })),
  ],
};

const mesh = {
  id: 'mesh', arc: 5, title: 'Mesh math', tier: 'observe', requires: ['twoaddr'],
  blurb: 'Why a tailnet is a mesh and not a hub.',
  needs: hasTailnet,
  steps: [
    value('count', 'mesh', (env, ctx) => {
      const n = peersOnline(env.snap).length + 1;
      ctx.n = n;
      return { prompt: `${n} tailnet machines are online, including this one. In a full mesh, each one keeps a WireGuard config for every other. How many configs is that in total?`, placeholder: 'a number', answers: [String(n * (n - 1))], why: `n × (n − 1) = ${n} × ${n - 1} = ${n * (n - 1)}. Keeping that many keys in sync by hand is why a coordination server hands them out.` };
    }),
    mc('carries', 'mesh', (env) => {
      const p = peersOnline(env.snap).find((x) => pathOf(x) === 'direct') ?? peersOnline(env.snap)[0];
      if (!p) return null;
      const relayed = pathOf(p) === 'relay';
      return {
        prompt: `When this computer sends a file to ${p.label}, what carries the bytes right now?`, highlight: [peerNode(p)],
        options: [
          { id: 'direct', correct: !relayed, text: 'A WireGuard tunnel straight between the two machines', why: relayed ? `${p.label} is relayed right now, so this time it isn’t direct.` : 'The two machines talk directly; Tailscale’s servers aren’t in the path.' },
          { id: 'coord', text: 'Tailscale’s coordination server', why: 'The coordination server hands out keys and addresses. It carries virtually no traffic.' },
          { id: 'derp', correct: relayed, text: 'A DERP relay city', why: relayed ? `Yes: ${p.label} is relayed through ${relayName(env.snap, p.ping?.via ?? p.relay)}, still end-to-end encrypted.` : 'DERP is the fallback when a direct path can’t be made. This link is direct.' },
        ],
      };
    }),
  ],
};

const whoisthat = {
  id: 'whoisthat', arc: 5, title: 'Who is that?', tier: 'observe', requires: ['twoaddr'],
  blurb: 'Owners, tags and key expiry.',
  needs: (env) => hasTailnet(env) ?? ((env.snap.tailnet?.peers ?? []).length ? null : 'No other tailnet machines.'),
  steps: [
    info('whois', (env) => {
      const p = peersOnline(env.snap).find((x) => v4(x)) ?? env.snap.tailnet.peers.find((x) => v4(x));
      return { text: `Every machine joins as someone’s device or as a tagged device (owned by the tailnet, for servers). Run whois on ${p.label} and read who owns it.`, cmd: { id: 'ts-whois', arg: v4(p) } };
    }),
    mc('expiry', 'identity', (env) => {
      const list = (env.snap.tailnet?.peers ?? []).filter((p) => p.keyExpiry && !p.keyExpiry.startsWith('0001')).sort((a, b) => a.keyExpiry.localeCompare(b.keyExpiry)).slice(0, 3);
      if (list.length < 2) return null;
      return {
        prompt: 'Which machine’s key expires soonest?', keepOrder: false,
        options: list.map((p, i) => ({ id: p.id, correct: i === 0, text: p.label, why: i === 0 ? `${p.label}’s key expires ${new Date(p.keyExpiry).toDateString()}. Keys expire (180 days by default) so a lost device stops working on its own; re-authenticating renews it.` : `${p.label}’s expires ${new Date(p.keyExpiry).toDateString()}.` })),
        answerHighlight: [peerNode(list[0])],
      };
    }),
  ],
};

const handshake = {
  id: 'handshake', arc: 5, title: 'Stale handshake', tier: 'observe', requires: ['whoisthat'],
  blurb: 'An old handshake on an online machine usually means idle.',
  needs: (env) => hasTailnet(env) ?? (peersOnline(env.snap).filter((p) => p.lastHandshake).length >= 2 ? null : 'Needs two online tailnet machines that have handshaked with this one.'),
  overlay: 'handshake',
  steps: [
    point('oldest', 'handshake', (env) => {
      const list = peersOnline(env.snap).filter((p) => p.lastHandshake).sort((a, b) => a.lastHandshake.localeCompare(b.lastHandshake));
      const oldest = list[0];
      const ties = list.filter((p) => Date.parse(p.lastHandshake) - Date.parse(oldest.lastHandshake) < 60_000);
      return { prompt: 'Click the online tailnet machine whose last WireGuard handshake with you is oldest. Peer dossiers don’t show it; run tailscale status or think about which one you’ve used least.', targets: ties.map(peerNode), why: `${oldest.label}: last handshake ${ago(oldest.lastHandshake)} ago.` };
    }),
    mc('why', 'handshake', () => ({
      prompt: 'A machine shows as online but its last handshake was hours ago. What’s most likely?',
      options: [
        { id: 'idle', correct: true, text: 'Nothing is wrong; you just haven’t sent it anything lately', why: 'WireGuard handshakes when traffic starts and every two minutes while it flows. Online status comes from the coordination server, not from the tunnel.' },
        { id: 'broken', text: 'The tunnel is broken', why: 'A broken path shows up when you try to use it; an old handshake alone means idle.' },
        { id: 'expired', text: 'Its key has expired', why: 'An expired key takes the machine off the tailnet; it wouldn’t show as online.' },
      ],
    })),
  ],
};

const roaming = {
  id: 'roaming', arc: 5, title: 'Roaming', tier: 'observe', requires: ['twoaddr'],
  blurb: 'Move a phone to mobile data and watch what changes.',
  needs: (env) => hasTailnet(env) ?? (peersOnline(env.snap).some((p) => /ios|android/i.test(p.os ?? '')) ? null : 'Needs a phone on your tailnet, online.'),
  steps: [
    predict('what', 'endpoints', (env, ctx) => {
      const p = peersOnline(env.snap).find((x) => /ios|android/i.test(x.os ?? ''));
      ctx.peer = { id: p.id, ip: v4(p), addr: p.curAddr, relay: p.relay, label: p.label };
      return { prompt: `When ${p.label} moves from Wi-Fi to mobile data, what changes on the tailnet?`, highlight: [peerNode(p)], options: [{ id: 'endpoint', text: 'Its endpoint (the real address and port) changes; its 100.x stays' }, { id: 'ip', text: 'It gets a new 100.x address' }, { id: 'nothing', text: 'Nothing changes' }] };
    }, (answer) => ({ correct: answer === 'endpoint', text: 'Next, try it and see.' })),
    state('move', 'endpoints', (env, ctx) => ({ prompt: `Switch ${ctx.peer.label} from Wi-Fi to mobile data, open any app that uses the internet, wait ten seconds, then press Check.` }), (ex, env, ctx) => {
      const p = env.snap.tailnet?.peers.find((x) => x.id === ctx.peer.id);
      if (!p) return { correct: false, waiting: true, text: 'It isn’t on the tailnet right now.' };
      const moved = p.curAddr !== ctx.peer.addr || (p.relay && !p.curAddr);
      if (!moved) return { correct: false, waiting: true, text: `Still the same endpoint (${p.curAddr ?? `relay ${p.relay}`}). Give it a moment and check again.` };
      return { correct: true, text: `Endpoint went from ${ctx.peer.addr ?? 'relay'} to ${p.curAddr ?? `relay ${p.relay}`}, and its address is still ${v4(p)}. Connections inside the tunnel keep working because they only know the 100.x address.`, highlight: [peerNode(p)] };
    }),
  ],
};

// --------------------------------------------------------------- arc 6 ----

const needsNetcheck = (env) => hasTailnet(env) ?? (env.snap.netcheck ? null : 'Waiting for Tailscale’s netcheck.');

const readnat = {
  id: 'readnat', arc: 6, title: 'Read your NAT', tier: 'observe', requires: ['twoaddr', 'publicface'],
  blurb: 'Read netcheck yourself and classify your router.',
  needs: needsNetcheck,
  overlay: 'nat',
  recognition: { id: 'nat-reader', name: 'NAT reader', text: 'Read your router’s NAT behaviour from netcheck’s raw output.' },
  steps: [
    info('run', () => ({ text: 'Run netcheck and read it yourself. Look for UDP, IPv6, MappingVariesByDestIP and PortMapping.', cmd: { id: 'ts-netcheck' } })),
    mc('kind', 'nat-types', (env) => {
      const hard = !!env.snap.netcheck.mappingVariesByDestIP;
      return {
        prompt: 'Is your router’s NAT easy or hard?', keepOrder: true,
        options: [
          { id: 'easy', correct: !hard, text: 'Easy: it keeps the same outside port whatever the destination', why: hard ? 'netcheck says MappingVariesByDestIP: true, so it’s not easy.' : 'MappingVariesByDestIP is false: one outside port per inside socket, which hole punching handles well.' },
          { id: 'hard', correct: hard, text: 'Hard: it picks a different outside port for each destination', why: hard ? 'MappingVariesByDestIP: true. The port another machine learns from a STUN server isn’t the one it will see, so direct paths are harder.' : 'MappingVariesByDestIP is false, so it’s not hard.' },
          { id: 'none', text: 'No NAT: this computer has a public address', why: `Your address ${env.snap.host.ip} is private, so there’s at least one NAT.` },
        ],
      };
    }),
    mc('mapping', 'nat-types', (env) => {
      const nc = env.snap.netcheck;
      const any = nc.upnp || nc.pmp || nc.pcp;
      return {
        prompt: 'Can your router open ports when a program asks it to (UPnP, NAT-PMP or PCP)?', keepOrder: true,
        options: [
          { id: 'yes', correct: !!any, text: 'Yes', why: any ? `PortMapping lists ${[nc.upnp && 'UPnP', nc.pmp && 'NAT-PMP', nc.pcp && 'PCP'].filter(Boolean).join(', ')}.` : 'PortMapping is empty in netcheck, so no.' },
          { id: 'no', correct: !any, text: 'No', why: any ? 'netcheck found a port-mapping protocol answering.' : 'PortMapping is empty: none of the three protocols answered. That’s safer, and Tailscale copes without it.' },
        ],
      };
    }),
    explain('words', 'nat-types', (env) => ({
      prompt: `In your own words: what does MappingVariesByDestIP: ${env.snap.netcheck.mappingVariesByDestIP} mean, and why does it matter for Tailscale?`,
      model: 'It says whether the router gives one outside port to a socket for every destination (false) or a new one per destination (true). Tailscale learns its outside address from STUN servers and tells peers to send there. If the mapping varies, that learned port is wrong for the peer, so direct connections need more guessing or fall back to a relay.',
      rubric: ['Explains outside port reused vs changed per destination', 'Connects it to the address peers are told to use', 'Says hard NAT makes direct paths harder, so relays are used more'],
    })),
  ],
};

const homederp = {
  id: 'homederp', arc: 6, title: 'Home relay on the compass', tier: 'observe', requires: ['readnat'],
  blurb: 'Is your home relay the nearest city?',
  needs: (env) => needsNetcheck(env) ?? (homeRelay(env.snap) ? null : 'No home relay measured yet.'),
  steps: [
    predict('which', 'derp-home', (env) => {
      const s = env.snap;
      const pref = homeRelay(s);
      const withPos = s.derp.filter((r) => r.lat != null);
      const near = s.home ? [...withPos].sort((a, b) => km(s.home, a) - km(s.home, b)) : withPos;
      const opts = [pref, ...near.filter((r) => r !== pref).slice(0, 2)].map((r) => ({ id: r.code, text: r.name }));
      return { prompt: 'Which relay city is your home relay, the one this computer reaches DERP through by default?', options: opts.sort(() => Math.random() - 0.5) };
    }, (answer, ex, env) => {
      const s = env.snap;
      const pref = homeRelay(s);
      const nearest = s.home ? [...s.derp.filter((r) => r.lat != null)].sort((a, b) => km(s.home, a) - km(s.home, b))[0] : null;
      return {
        correct: answer === pref.code,
        text: `Your home relay is ${pref.name} at ${pref.latency ?? '?'} ms.${nearest && nearest !== pref ? ` The nearest on the map is ${nearest.name} (${nearest.latency ?? '?'} ms).` : ''} Tailscale picks the relay with the lowest measured latency, not the shortest distance: cables don’t run in straight lines.`,
        highlight: [`derp:${pref.code}`, ...(nearest && nearest !== pref ? [`derp:${nearest.code}`] : [])],
      };
    }),
    point('click', 'derp-home', (env) => {
      const pref = homeRelay(env.snap);
      return { prompt: 'Click your home relay on the map.', targets: [`derp:${pref.code}`], why: `${pref.name} has the lowest latency from here, ${pref.latency} ms.` };
    }),
  ],
};

const upgrade = {
  id: 'upgrade', arc: 6, title: 'Watch the upgrade', tier: 'observe', requires: ['homederp'],
  blurb: 'A new connection starts on a relay and then goes direct.',
  needs: (env) => hasTailnet(env) ?? (peersOnline(env.snap).some((p) => v4(p)) ? null : 'No other tailnet machine is online.'),
  steps: [
    predict('first', 'derp-upgrade', (env, ctx) => {
      const ps = peersOnline(env.snap).filter((p) => v4(p));
      const p = ps.find((x) => !x.active) ?? ps[0];
      ctx.peer = { ip: v4(p), label: p.label, node: peerNode(p) };
      return { prompt: `Roundtrip will run tailscale ping on ${p.label}${p.active ? '' : ', which is idle'}. How will the first reply travel?`, highlight: [peerNode(p)], options: [{ id: 'derp', text: 'Through a DERP relay' }, { id: 'direct', text: 'Directly' }], cmd: true };
    }, async (answer, ex, env, ctx) => {
      const r = await env.run('ts-ping', ctx.peer.ip);
      const pongs = parseTsPing(r.output);
      ctx.pongs = pongs;
      if (!pongs.length) return { correct: false, text: 'No replies came back. The machine may have gone to sleep.', output: `$ ${r.shown}\n${r.output}` };
      const actual = pongs[0].path === 'direct' ? 'direct' : 'derp';
      return {
        correct: answer === actual,
        text: actual === 'derp' ? `The first pong came via DERP(${pongs[0].via}). Tailscale sends through a relay at once while it works out a direct path in the background.` : 'The first pong was already direct: the two machines had a recent direct path, so there was nothing to upgrade. An idle peer that hasn’t talked for a while usually shows the relay first.',
        output: `$ ${r.shown}\n${r.output}`, highlight: [ctx.peer.node],
      };
    }),
    value('count', 'derp-upgrade', (env, ctx) => {
      const pongs = ctx.pongs ?? [];
      if (!pongs.length) return null;
      const firstDirect = pongs.findIndex((p) => p.path === 'direct');
      const n = firstDirect === -1 ? pongs.length : firstDirect;
      return { prompt: 'Read the output: how many replies came through a relay before the path went direct?', placeholder: 'a number', answers: [String(n)], why: firstDirect === -1 ? `All ${n} replies went through a relay: no direct path this time.` : n === 0 ? 'None: it was direct from the start.' : `${n} relayed, then direct. tailscale ping stops as soon as it gets a direct reply.` };
    }, { review: false }),
  ],
};

const predictpath = {
  id: 'predictpath', arc: 6, title: 'Predict the path', tier: 'observe', requires: ['upgrade'],
  blurb: 'Direct or relayed, for every online machine.',
  needs: (env) => hasTailnet(env) ?? (peersOnline(env.snap).length ? null : 'No other tailnet machine is online.'),
  steps: [
    predict('each', 'paths', (env) => {
      const ps = peersOnline(env.snap).slice(0, 6);
      return {
        prompt: 'For each online machine, is its connection to this computer direct or relayed right now?',
        options: [], items: ps.map((p) => ({ id: p.id, text: p.label })),
        choices: [{ id: 'direct', text: 'Direct' }, { id: 'relay', text: 'Relayed' }],
      };
    }, (answer, ex, env) => {
      let right = 0;
      const lines = ex.items.map((it) => {
        const p = env.snap.tailnet.peers.find((x) => x.id === it.id);
        const actual = p ? pathOf(p) : 'off';
        if (answer[it.id] === actual) right++;
        return `${answer[it.id] === actual ? '✓' : '✗'} ${it.text}: ${actual === 'relay' ? `relayed via ${relayName(env.snap, p.ping?.via ?? p.relay)}` : actual === 'direct' ? `direct${p.curAddr ? ` to ${p.curAddr}` : ''}` : 'offline now'}`;
      });
      return { correct: right === ex.items.length, text: `${right} of ${ex.items.length}.\n${lines.join('\n')}\nMachines on your own LAN almost always connect directly. Relays show up when both sides are behind NAT and at least one is hard.` };
    }),
  ],
};

const relaysee = {
  id: 'relaysee', arc: 6, title: 'Can the relay read it?', tier: 'observe', requires: ['homederp'],
  blurb: 'What a DERP relay can and can’t see.',
  needs: needsNetcheck,
  steps: [
    mc('read', 'derp-privacy', (env) => {
      const r = homeRelay(env.snap);
      return {
        prompt: `When a connection is relayed through ${r.name}, can whoever runs that relay read your traffic?`, highlight: [`derp:${r.code}`],
        options: [
          { id: 'no', correct: true, text: 'No: it forwards packets that are already WireGuard-encrypted', why: 'DERP only sees which public keys are talking and how much. It never has the keys to decrypt.' },
          { id: 'yes', text: 'Yes: relays decrypt and re-encrypt traffic', why: 'That’s how some VPN servers work, but DERP never holds your private keys.' },
          { id: 'dns', text: 'Only your DNS lookups', why: 'DNS inside the tailnet travels in the same encrypted tunnel.' },
        ],
      };
    }),
  ],
};

const birthday = {
  id: 'birthday', arc: 6, title: 'Birthday math', tier: 'observe', requires: ['readnat'],
  blurb: 'How guessing ports gets through a hard NAT.',
  steps: [
    info('idea', () => ({
      text: 'When one side has a hard NAT, the other side can’t know which outside port to aim at. Tailscale’s trick: the hard side opens many ports at once, and the easy side probes random ports. Like the birthday paradox, a match comes surprisingly fast. With 256 ports open, 174 random probes give about a 50% chance of a hit.',
    })),
    value('probes', 'nat-odds', () => ({ prompt: 'With 256 ports open on the hard side, about how many random probes give a 98% chance of a hit?', placeholder: 'a number', answers: ['1024'], why: 'About 1,024 probes for 98%, and 2,048 for 99.9%, from Tailscale’s “How NAT traversal works”. At 100 probes a second that’s about 10 seconds.' })),
  ],
};

const doublenat = {
  id: 'doublenat', arc: 6, title: 'Double-NAT detective', tier: 'observe', requires: ['readnat', 'publicface'],
  blurb: 'Is there a second NAT beyond your router?',
  needs: needsNetcheck,
  steps: [
    explain('case', 'double-nat', (env) => {
      const seen = env.snap.netcheck.globalV4?.split(':')[0] ?? 'unknown';
      const wan = env.data.wanIp;
      return {
        prompt: `${wan ? `You reported your router’s WAN address as ${wan}.` : 'You didn’t report your router’s WAN address.'} Tailscale sees you from outside as ${seen}. Is there a second NAT between your router and the internet? What would that mean for port forwarding, and for Tailscale?`,
        model: `Compare the two. If they match, your router holds the public address and port forwarding on it can work. If the WAN address is private or in 100.64.0.0/10, your provider (or another router) does more NAT, so a port forward on your router can’t be reached from outside. Tailscale still works either way: both ends dial out, try to punch through, and use a relay if they can’t.`,
        rubric: ['Compares the WAN address with the outside address', 'Says a mismatch or a 100.64/private WAN means another NAT', 'Says port forwarding stops working behind it but Tailscale still connects'],
      };
    }),
  ],
};

const upnp = {
  id: 'upnp', arc: 6, title: 'UPnP toggle', tier: 'local', optional: true, requires: ['readnat'],
  blurb: 'Optional: turn UPnP on briefly and watch netcheck notice.',
  needs: needsNetcheck,
  steps: [
    info('warn', () => ({
      warn: true,
      text: 'This changes a router setting. With UPnP on, any program on any device in your home can open ports on your router without asking you. Only do this to watch the change, then turn it off again in the last step. Undo: switch UPnP off in the router’s admin page.',
    })),
    state('on', 'port-mapping', () => ({ prompt: 'Turn UPnP on in your router’s admin page, then press Check. Roundtrip runs a fresh netcheck, which takes a few seconds.', warn: 'Changes a router setting' }), async (ex, env) => {
      const nc = await env.netcheck();
      if (!nc) return { correct: false, waiting: true, text: 'netcheck didn’t answer. Try again.' };
      const on = nc.upnp || nc.pmp || nc.pcp;
      return on ? { correct: true, text: `PortMapping now shows ${[nc.upnp && 'UPnP', nc.pmp && 'NAT-PMP', nc.pcp && 'PCP'].filter(Boolean).join(', ')}. Tailscale can ask the router for a port, which makes direct paths easier.` } : { correct: false, waiting: true, text: 'netcheck still sees no port mapping. Some routers take a minute; check again.' };
    }),
    state('off', 'port-mapping', () => ({ prompt: 'Now turn UPnP off again and press Check.', warn: 'Restores the setting' }), async (ex, env) => {
      const nc = await env.netcheck();
      if (!nc) return { correct: false, waiting: true, text: 'netcheck didn’t answer. Try again.' };
      const on = nc.upnp || nc.pmp || nc.pcp;
      return on ? { correct: false, waiting: true, text: 'netcheck still sees port mapping. Turn it off and check again.' } : { correct: true, text: 'Port mapping is off again. Direct paths still work for most peers without it.' };
    }),
  ],
};

// Recorded output from a network where a peer stays relayed, for when the
// learner's own network never produces one. Shown in its own pane, labelled.
const SIMULATED = {
  netcheck: 'Report:\n\t* UDP: true\n\t* IPv4: yes, 198.51.100.20:41641\n\t* MappingVariesByDestIP: true\n\t* PortMapping: \n\t* Nearest DERP: Frankfurt',
  peer: 'Peer “phone” (on mobile data):\n\t* IPv4: yes, 100.64.18.9 behind carrier-grade NAT\n\t* MappingVariesByDestIP: true',
  ping: 'pong from phone (100.88.1.2) via DERP(fra) in 48ms\npong from phone (100.88.1.2) via DERP(fra) in 51ms\npong from phone (100.88.1.2) via DERP(fra) in 47ms\n…10 of 10 via DERP',
};

const relayed = {
  id: 'relayed', arc: 6, title: 'A peer went relayed', tier: 'observe', capstone: true, requires: ['predictpath', 'relaysee', 'readnat'],
  blurb: 'Capstone: find why a link is relayed, live or from a recording.',
  recognition: { id: 'pathfinder', name: 'Pathfinder', text: 'Diagnosed a relayed path on your own tailnet.', live: true },
  steps: [
    info('case', (env, ctx) => {
      const p = peersOnline(env.snap).find((x) => pathOf(x) === 'relay');
      ctx.live = !!p;
      if (p) {
        ctx.peer = p.label;
        return { text: `Live case: ${p.label} is relayed through ${relayName(env.snap, p.ping?.via ?? p.relay)} right now. Gather clues: your netcheck, its OS and network, and a tailscale ping.`, cmd: { id: 'ts-netcheck' }, highlight: [peerNode(p)] };
      }
      return { simulated: true, text: `No peer is relayed on your tailnet right now (that’s normal: most links go direct). This case is a recording from another network, labelled simulated. Nothing here is drawn on your map.\n\n${SIMULATED.netcheck}\n\n${SIMULATED.peer}\n\n${SIMULATED.ping}` };
    }),
    mc('cause', 'paths', (env, ctx) => ({
      prompt: `What most likely keeps ${ctx.live ? ctx.peer : 'the phone'} relayed?`,
      options: [
        { id: 'hard', correct: true, text: 'Both sides are behind NAT and at least one is hard, so hole punching keeps failing', why: 'Relays are the fallback when neither side can predict the other’s outside port. Hard NAT on one side plus NAT on the other is the classic case.' },
        { id: 'far', text: 'The relay city is far away', why: 'Distance decides which relay is used, not whether one is needed.' },
        { id: 'down', text: 'Tailscale is having an outage', why: 'An outage would break more than one path; a relay is the system working as designed.' },
      ],
    })),
    explain('fix', 'paths', () => ({
      prompt: 'What could make that link go direct, and what would you check first?',
      model: 'Check netcheck on both ends: UDP allowed, MappingVariesByDestIP, PortMapping. Then: let the hard side open a port (UPnP/NAT-PMP or a single forwarded UDP port), move one side off the hard NAT (a different network instead of mobile data), or add a peer relay you control. Leave it relayed if it’s fast enough: traffic is end-to-end encrypted either way.',
      rubric: ['Starts from netcheck on both ends', 'Names at least one real fix (port mapping or forward, different network, peer relay)', 'Notes the relayed link is still encrypted'],
    })),
  ],
};

export const ARCS = [
  { id: 1, title: 'Home base', blurb: 'Your own address, your subnet and your router.', quests: [whoami, fence, router, publicface, boundary] },
  { id: 2, title: 'Neighbours', blurb: 'ARP, MACs, DHCP, latency and traffic on your LAN.', quests: [rollcall, silent, masks, lease, ladder, talking, cartographer] },
  { id: 5, title: 'The tailnet', blurb: 'Tailnet addresses, the mesh, keys and handshakes.', quests: [twoaddr, samerange, mesh, whoisthat, handshake, roaming] },
  { id: 6, title: 'Paths', blurb: 'NAT, relays and how connections go direct.', quests: [readnat, homederp, upgrade, predictpath, relaysee, birthday, doublenat, upnp, relayed] },
];

export const QUESTS = new Map(ARCS.flatMap((a) => a.quests.map((q) => [q.id, { ...q, arc: a.id }])));
