import { glyphSvg, TYPE_NAMES } from './glyphs.js';
import { esc, ago, ms, bytes, until, serviceName, OS_NAMES } from './util.js';
import { describePort } from './ports.js';

const fact = (k, v) => (v == null || v === '' ? '' : `<dt>${esc(k)}</dt><dd>${v}</dd>`);
const facts = (...items) => `<dl class="facts">${items.join('')}</dl>`;

function peerPath(p, regions) {
  if (!p.online) return { cls: 'off', short: p.lastSeen ? `Offline, ${ago(p.lastSeen)}` : 'Offline' };
  const ping = p.ping?.path ? p.ping : null;
  const direct = ping ? ping.path === 'direct' : !!p.curAddr;
  if (direct) {
    return {
      cls: 'direct',
      short: `Direct${ping ? `, ${ms(ping.ms)}` : ''}`,
      long: p.onLan ? `Direct over your local network to ${esc(p.curAddr)}` : `Direct to ${esc(p.curAddr ?? ping?.via ?? '')}`,
    };
  }
  const code = ping?.via ?? p.relay;
  const city = regions.get(code)?.name ?? code;
  return {
    cls: 'relay',
    short: `Relayed via ${code}${ping ? `, ${ms(ping.ms)}` : ''}`,
    long: `Relayed through Tailscale’s ${esc(city)} server`,
  };
}

const isNew = (snap, key) => snap.events.some((e) => e.kind === 'new' && e.subject === key && Date.now() - Date.parse(e.at) < 15 * 60_000);

// ------------------------------------------------------------ overview ----

function overview(snap) {
  const regions = new Map(snap.derp.map((r) => [r.code, r]));
  const online = snap.devices.filter((d) => d.online);
  const offline = snap.devices.filter((d) => !d.online);

  const devRow = (d) => `
    <li><button type="button" class="row${d.online ? '' : ' off'}" data-select="${d.self ? 'self' : `lan:${esc(d.key)}`}">
      <span class="ico">${glyphSvg(d.type)}</span>
      <span class="name">${esc(d.label)}${isNew(snap, d.key) ? '<span class="badge-new" title="New"></span>' : ''}<span class="sub2">${esc(d.ip)}${d.peerId ? ', on tailnet' : ''}</span></span>
      <span class="meta">${d.self ? 'you' : d.online ? (d.rtt != null ? ms(d.rtt) : 'no ping') : ago(d.lastSeen)}</span>
    </button></li>`;

  let html = `<h3>Local network</h3>`;
  if (!snap.host.cidr) {
    html += `<p class="empty">No local network found. Connect to Wi-Fi or Ethernet and Roundtrip will scan it.</p>`;
  } else {
    html += `<p class="context">${esc(snap.host.cidr)} on ${esc(snap.host.iface)}, ${online.length} device${online.length === 1 ? '' : 's'} here now</p>`;
    if (!snap.lan.sweepAvailable) html += `<p class="muted">Install nmap to find devices that haven’t talked to this computer recently.</p>`;
    if (!snap.lan.at && snap.lan.running) html += `<p class="empty">Scanning ${esc(snap.host.cidr)} for the first time…</p>`;
    html += `<ul class="rows">${online.map(devRow).join('')}</ul>`;
    if (offline.length) {
      html += `<p class="context" style="margin-top:14px">Seen before, quiet now</p><ul class="rows">${offline.map(devRow).join('')}</ul>`;
    }
  }

  const tn = snap.tailnet;
  html += `<h3>Tailnet</h3>`;
  if (!tn) {
    html += `<p class="empty">Tailscale isn’t running on this computer. Start it with <code>tailscale up</code> to see your tailnet here.</p>`;
  } else {
    const on = tn.peers.filter((p) => p.online).length;
    html += `<p class="context">${esc(tn.magicDNS ?? tn.name)}, ${on} of ${tn.peers.length} other machines online</p><ul class="rows">`;
    for (const p of tn.peers) {
      const path = peerPath(p, regions);
      const id = p.lanKey ? `lan:${p.lanKey}` : `ts:${p.id}`;
      html += `<li><button type="button" class="row${p.online ? '' : ' off'}" data-select="${esc(id)}">
        <span class="ico">${glyphSvg(p.type)}</span>
        <span class="name">${esc(p.label)}<span class="sub2">${esc(p.ips[0] ?? '')}${p.exitNodeOption ? ', exit node' : ''}${p.routes.length ? ', subnet router' : ''}</span></span>
        <span class="meta ${path.cls}">${esc(path.short)}</span>
      </button></li>`;
    }
    html += `</ul>`;
  }

  const nc = snap.netcheck;
  if (tn && nc) {
    const pref = snap.derp.find((r) => r.preferred);
    const notes = [];
    if (!nc.udp) notes.push('UDP is blocked on this network, so every tailnet connection has to be relayed.');
    if (nc.mappingVariesByDestIP) notes.push('Your router gives each destination a different public port (a “hard” NAT). Peers behind similar routers may only reach you through a relay.');
    if (!nc.upnp && !nc.pmp && !nc.pcp) notes.push('Your router doesn’t offer automatic port mapping (UPnP, NAT-PMP or PCP), which would help direct connections.');
    else notes.push(`Your router offers port mapping (${[nc.upnp && 'UPnP', nc.pmp && 'NAT-PMP', nc.pcp && 'PCP'].filter(Boolean).join(', ')}), which helps direct connections.`);
    html += `<h3>Path quality</h3>`;
    if (pref) html += `<p>Your nearest relay is <button type="button" class="linklike" data-select="derp:${esc(pref.code)}">${esc(pref.name)}</button> at ${ms(pref.latency)}.</p>`;
    html += notes.map((n) => `<p class="muted">${n}</p>`).join('');
  }

  const v = snap.virtual;
  const activeNets = v.docker.filter((n) => n.containers.length);
  const vpns = v.vpns.filter((x) => x.up && x.ip);
  if (activeNets.length || vpns.length) {
    html += `<h3>On this computer</h3><p class="context">Virtual networks that live inside ${esc(snap.host.hostname)}</p><ul class="rows">`;
    for (const n of activeNets) {
      for (const c of n.containers) {
        html += `<li><button type="button" class="row" data-select="ctr:${esc(c.name)}"><span class="ico">${glyphSvg('container')}</span>
          <span class="name">${esc(c.name)}<span class="sub2">${esc(n.project ?? n.name)}, ${esc(c.ip)}</span></span>
          <span class="meta">${c.rtt != null ? ms(c.rtt) : ''}</span></button></li>`;
      }
    }
    for (const x of vpns) {
      html += `<li><button type="button" class="row" data-select="vpn:${esc(x.name)}"><span class="ico">${glyphSvg('vpn')}</span>
        <span class="name">${esc(x.name)}<span class="sub2">VPN tunnel, ${esc(x.ip)}</span></span><span class="meta"></span></button></li>`;
    }
    html += `</ul>`;
  }

  html += `<h3>Recent changes</h3>`;
  html += snap.events.length ? eventList(snap.events.slice(0, 14)) : `<p class="empty">Nothing yet. Changes appear here as devices come and go.</p>`;
  return html;
}

function eventList(events) {
  return `<ul class="events">${events.map((e) => `<li><span class="dot ${esc(e.kind)}"></span><span>${esc(e.text)}</span><time datetime="${esc(e.at)}">${ago(e.at)}</time></li>`).join('')}</ul>`;
}

// -------------------------------------------------------------- detail ----

function titleBlock(label, renameTarget, state) {
  if (renameTarget && state.renaming) {
    return `<form class="rename" data-rename-form="${esc(JSON.stringify(renameTarget))}">
      <label class="sr-only" for="rename-input">Name</label>
      <input id="rename-input" name="name" value="${esc(state.renamingValue ?? label)}" autocomplete="off" maxlength="60">
      <button class="btn" type="submit">Save name</button>
    </form>`;
  }
  return `<div class="title-row"><h2>${esc(label)}</h2>${renameTarget ? '<button type="button" class="linklike" data-action="rename">Rename</button>' : ''}</div>`;
}

function tailnetFacts(p, snap) {
  const regions = new Map(snap.derp.map((r) => [r.code, r]));
  const path = peerPath(p, regions);
  const home = regions.get(p.relay);
  return facts(
    p.self ? '' : fact('Connection', `<span class="${path.cls}">${path.long ?? esc(path.short)}</span>`),
    p.ping?.failed ? fact('Round trip', `No reply to <code>tailscale ping</code> ${ago(p.ping.at)}. Its access rules may block pings.`)
      : p.ping ? fact('Round trip', `${ms(p.ping.ms)}, measured ${ago(p.ping.at)}`) : '',
    fact('Tailscale name', esc(p.dnsName || p.hostName)),
    fact('Tailscale IPs', p.ips.map(esc).join('<br>')),
    fact('Operating system', esc(OS_NAMES[p.os] ?? p.os)),
    fact('Owner', p.user ? esc(p.user) : null),
    fact('Home relay', home ? `<button type="button" class="linklike" data-select="derp:${esc(home.code)}">${esc(home.name)}</button>` : null),
    p.exitNode ? fact('Exit node', 'Your internet traffic goes through this machine') : p.exitNodeOption ? fact('Exit node', 'Available as an exit node') : '',
    p.routes.length ? fact('Shares subnets', p.routes.map(esc).join('<br>')) : '',
    p.tags.length ? fact('Tags', p.tags.map(esc).join(', ')) : '',
    p.self ? '' : fact('Traffic', `${bytes(p.rx)} received, ${bytes(p.tx)} sent`),
    !p.online && p.lastSeen ? fact('Last online', ago(p.lastSeen)) : '',
    p.keyExpiry ? fact('Key expires', until(p.keyExpiry)) : '',
    p.created ? fact('Joined tailnet', ago(p.created)) : '',
  );
}

function deviceDetail(snap, d, state) {
  const peer = d.peerId ? (d.self ? snap.tailnet?.self : snap.tailnet?.peers.find((p) => p.id === d.peerId)) : null;
  let html = titleBlock(d.label, d.self ? null : { kind: 'device', key: d.key }, state);
  if (d.self) html += `<p class="why">This is the computer running Roundtrip. Everything on the map is measured from here.</p>`;
  else html += `<p class="why">${esc(TYPE_NAMES[d.type] ?? 'Device')}. ${d.type === 'unknown' ? 'No identifying clues yet; a port scan may help.' : `Guessed because it ${d.why.map(esc).join(' and ')}.`}</p>`;

  const slow = d.rtt != null && d.rtt > 50 && !d.self;
  html += facts(
    d.self ? '' : fact('Round trip', d.online ? (d.rtt != null ? `${ms(d.rtt)}${slow ? '<br><span class="muted">Slow for a local device. It’s probably saving power on Wi-Fi.</span>' : ''}` : 'Didn’t answer ping, but it’s on the network') : 'Not on the network right now'),
    fact('IP address', esc(d.ip)),
    fact('MAC address', d.mac ? `${esc(d.mac)}${d.randomMac ? '<br><span class="muted">A private address. Phones and tablets make these up per network.</span>' : ''}` : null),
    fact('Made by', d.vendor ? esc(d.vendor) : null),
    fact('Hostname', d.hostname ? esc(d.hostname) : null),
    fact('Advertised as', d.mdnsName && d.mdnsName !== d.label ? esc(d.mdnsName) : null),
    d.self ? '' : fact('First seen', ago(d.firstSeen)),
    d.self || d.online ? '' : fact('Last seen', ago(d.lastSeen)),
  );

  if (peer) {
    html += `<h3>On the tailnet</h3>`;
    if (peer.hostName !== d.label) html += `<p class="context">Known to Tailscale as ${esc(peer.hostName)}</p>`;
    html += tailnetFacts(peer, snap);
  }

  if (d.services.length) {
    html += `<h3>Services it announces</h3><ul class="rows">${d.services.map((s) => `<li class="muted" style="padding:2px 0">${esc(serviceName(s.type))}${s.port ? `, port ${s.port}` : ''}</li>`).join('')}</ul>`;
  }

  html += portsSection(d, { kind: 'device', key: d.key, ip: d.ip, online: d.online, self: d.self });

  const evs = snap.events.filter((e) => e.subject === d.key || (peer && e.subject === `ts:${peer.id}`));
  if (evs.length) html += `<h3>History</h3>${eventList(evs.slice(0, 10))}`;

  if (!d.online && !d.self) {
    html += `<p style="margin-top:28px"><button type="button" class="btn" data-action="forget" data-key="${esc(d.key)}">Forget this device</button></p>`;
  }
  return html;
}

// What's listening on a device. Works for LAN devices (scanned on their LAN
// address) and tailnet peers (scanned on their Tailscale address). Results
// come from both manual scans and the background crawler.
const PHASE_TEXT = {
  common: 'common and web-dev ports',
  top1000: 'the 1,000 most common ports',
  sweep: 'the remaining ports',
  recheck: 'open and common ports again',
};
const n = (x) => x.toLocaleString('en-US');

function portsSection(info, t) {
  const attrs = `data-kind="${t.kind}" data-key="${esc(t.key)}"`;
  const off = t.online ? '' : 'disabled';
  const cov = info.coverage;
  const scanButtons = `<div class="scan-actions">
      <button type="button" class="btn" data-action="ports" data-depth="quick" ${attrs} ${off}>Scan common ports now</button>
      <button type="button" class="btn" data-action="ports" data-depth="full" ${attrs} ${off}>Scan all ports now</button>
    </div>`;
  let html = `<h3>Open ports</h3>`;

  // A scan you started
  if (info.portScan) {
    const pct = info.portScan.progress?.percent ?? 0;
    const step = /service/i.test(info.portScan.progress?.task ?? '') ? 'Identifying services' : 'Checking ports';
    html += `<p class="muted">${info.portScan.depth === 'full' ? 'Checking all 65,535 ports. This can take a few minutes.' : 'Checking common and web-dev ports. This takes under a minute.'}</p>
      <div class="scan-progress"><progress max="100" value="${pct}" aria-label="Port scan progress"></progress><span>${step}, ${Math.round(pct)}%</span></div>
      <button type="button" class="linklike" data-action="ports-cancel" ${attrs}>Stop scan</button>`;
  }

  // Open ports, newest knowledge first
  if (info.ports.length) {
    html += `<ul class="ports">${info.ports.map((p) => portItem(p, t)).join('')}</ul>`;
  } else if (cov.checked > 0 || cov.checkedAt) {
    html += `<p class="muted">No open ports found${cov.phase === 'done' ? '' : ' so far'}. It doesn’t accept incoming connections${t.viaTailnet ? ' over the tailnet' : ''} on the ports checked.</p>`;
  }

  if (info.closedPorts.length) {
    html += `<p class="context closed-head">Closed in the last day</p><ul class="ports closed">${info.closedPorts.map((p) => {
      const d = describePort(p);
      return `<li><span class="port-num">${p.port}</span><span class="port-what"><span class="port-name">${esc(d.what)}</span><span class="port-detail">Closed ${ago(p.closedAt)}</span></span></li>`;
    }).join('')}</ul>`;
  }

  // How much of the port range has been explored
  html += `<div class="coverage">`;
  if (cov.active) {
    const a = cov.active;
    const what = a.identifying ? 'Identifying what answers on newly found ports' : `Exploring ${PHASE_TEXT[a.kind] ?? 'ports'}${a.range ? ` (${a.range})` : ''}`;
    html += `<p class="muted"><span class="live-dot"></span>${what}${a.identifying ? '' : `, ${Math.round(a.progress ?? 0)}%`}</p>`;
  }
  if (cov.phase === 'done') {
    html += `<p class="muted">All ${n(cov.total)} ports explored ${ago(cov.sweptAt)}.${cov.checkedAt ? ` Open and common ports rechecked ${ago(cov.checkedAt)}.` : ''}</p>`;
  } else {
    const pct = (cov.checked / cov.total) * 100;
    html += `<div class="coverage-bar" role="img" aria-label="${n(cov.checked)} of ${n(cov.total)} ports explored"><span style="width:${pct.toFixed(2)}%"></span></div>`;
    html += `<p class="muted">${n(cov.checked)} of ${n(cov.total)} ports explored. ${t.online ? 'The rest are checked quietly in the background, a few thousand at a time.' : 'Exploring continues when it’s back online.'}${t.viaTailnet ? ' Scans go over Tailscale, so the tailnet’s access rules decide what’s reachable.' : ''}</p>`;
  }
  html += `</div>`;

  return html + (info.portScan ? '' : scanButtons);
}

function portItem(p, t) {
  const d = describePort(p);
  const host = t.ip.includes(':') ? `[${t.ip}]` : t.ip;
  const link = d.web ? `<a class="open-link" href="${d.web}://${esc(host)}:${p.port}/" target="_blank" rel="noopener noreferrer">Open</a>` : '';
  const detail = [p.product, p.extra].filter(Boolean).join(', ');
  const fresh = p.justOpened;
  return `<li>
    <span class="port-num">${p.port}</span>
    <span class="port-what"><span class="port-name">${esc(d.what)}</span>${link}
      ${detail ? `<span class="port-detail">${esc(detail)}</span>` : p.guessed ? '<span class="port-detail">Guessed from the port number; it didn’t say what it is</span>' : !p.service ? '<span class="port-detail">Not identified yet</span>' : ''}
      ${d.warn ? `<span class="port-warn">${esc(d.warn)}</span>` : ''}
      <span class="port-since${fresh ? ' fresh' : ''}">${fresh ? 'Opened' : 'Open since'} ${ago(p.firstSeen)}</span>
    </span>
  </li>`;
}

function peerDetail(snap, p, state) {
  let html = titleBlock(p.label, { kind: 'peer', key: p.id }, state);
  html += `<p class="why">${esc(OS_NAMES[p.os] ?? p.os)} machine on your tailnet${p.online ? '' : ', offline right now'}.</p>`;
  html += tailnetFacts(p, snap);
  html += portsSection(p, { kind: 'peer', key: p.id, ip: p.ips[0], online: p.online, viaTailnet: true });
  const evs = snap.events.filter((e) => e.subject === `ts:${p.id}`);
  if (evs.length) html += `<h3>History</h3>${eventList(evs.slice(0, 10))}`;
  return html;
}

function derpDetail(snap, r) {
  const peers = (snap.tailnet?.peers ?? []).filter((p) => p.online && !(p.ping?.path ? p.ping.path === 'direct' : p.curAddr) && (p.ping?.via || p.relay) === r.code);
  const homes = (snap.tailnet?.peers ?? []).filter((p) => p.relay === r.code);
  let html = `<h2>${esc(r.name)}</h2>`;
  html += `<p class="why">A Tailscale relay (DERP) server. When two machines can’t reach each other directly, their encrypted traffic passes through a relay like this one.</p>`;
  html += facts(
    fact('Your round trip', r.latency != null ? ms(r.latency) : 'Not measured yet'),
    fact('Region code', esc(r.code)),
    r.preferred ? fact('Status', 'Your nearest relay. Your machine uses it as home.') : '',
    fact('Relaying now', peers.length ? peers.map((p) => `<button type="button" class="linklike" data-select="ts:${esc(p.id)}">${esc(p.label)}</button>`).join(', ') : 'Nothing'),
    fact('Home relay for', homes.length ? homes.map((p) => esc(p.label)).join(', ') : 'No machines'),
  );
  return html;
}

function virtualDetail(snap) {
  const v = snap.virtual;
  let html = `<h2>Virtual networks</h2><p class="why">Networks that exist only inside ${esc(snap.host.hostname)}: Docker bridges and VPN tunnels. They answer in microseconds because packets never leave the machine.</p>`;
  for (const n of v.docker) {
    html += `<h3>${esc(n.project ?? n.name)}</h3><p class="context">${esc(n.name)} on ${esc(n.iface)}${n.subnet ? `, ${esc(n.subnet)}` : ''}</p>`;
    html += n.containers.length
      ? `<ul class="rows">${n.containers.map((c) => `<li><button type="button" class="row" data-select="ctr:${esc(c.name)}"><span class="ico">${glyphSvg('container')}</span><span class="name">${esc(c.name)}<span class="sub2">${esc(c.ip)}</span></span><span class="meta">${c.rtt != null ? ms(c.rtt) : ''}</span></button></li>`).join('')}</ul>`
      : `<p class="muted">No running containers.</p>`;
  }
  for (const x of v.vpns) {
    html += `<h3>${esc(x.name)}</h3><p class="context">VPN tunnel${x.ip ? `, ${esc(x.ip)}` : ''}, ${x.up ? 'up' : 'down'}</p>`;
  }
  return html;
}

function containerDetail(snap, name) {
  for (const n of snap.virtual.docker) {
    const c = n.containers.find((x) => x.name === name);
    if (c) {
      return `<h2>${esc(c.name)}</h2><p class="why">A Docker container on this computer.</p>` + facts(
        fact('Round trip', c.rtt != null ? ms(c.rtt) : null),
        fact('IP address', esc(c.ip)),
        fact('Network', esc(n.name)),
        fact('Compose project', n.project ? esc(n.project) : null),
        fact('Bridge', esc(n.iface)),
        fact('MAC address', c.mac ? esc(c.mac) : null),
      );
    }
  }
  return `<p class="empty">This container has stopped.</p>`;
}

export function renderPanel(snap, state) {
  const id = state.selected;
  if (!id) return overview(snap);
  const back = `<button type="button" class="back" data-select="">← All devices</button>`;
  let body = null;
  if (id === 'self') {
    const d = snap.devices.find((x) => x.self);
    body = d ? deviceDetail(snap, d, state) : null;
  } else if (id.startsWith('lan:')) {
    const d = snap.devices.find((x) => x.key === id.slice(4));
    body = d ? deviceDetail(snap, d, state) : null;
  } else if (id.startsWith('ts:')) {
    const p = snap.tailnet?.peers.find((x) => x.id === id.slice(3));
    body = p ? peerDetail(snap, p, state) : null;
  } else if (id.startsWith('derp:')) {
    const r = snap.derp.find((x) => x.code === id.slice(5));
    body = r ? derpDetail(snap, r) : null;
  } else if (id === 'virt') {
    body = virtualDetail(snap);
  } else if (id.startsWith('ctr:')) {
    body = containerDetail(snap, id.slice(4));
  } else if (id.startsWith('vpn:')) {
    body = virtualDetail(snap);
  }
  return back + (body ?? `<p class="empty">That device is no longer on the map.</p>`);
}
