import { Scope, CODES, nodeExposure } from './scope.js';
import { loadPortsets, drawPortspace, portAt, describeCell } from './portspace.js';
import { sound, play } from './sound.js';
import { describePort } from '../ports.js';
import { TYPE_NAMES } from '../glyphs.js';
import { esc, ago, ms, bytes, until, serviceName, OS_NAMES } from '../util.js';

const $ = (s) => document.querySelector(s);
const n = (x) => Number(x ?? 0).toLocaleString('en-US');

const state = {
  snap: null,
  selected: null,
  expanded: false,
  objective: null,
  targets: new Set(),
  targetColor: null,
  renaming: false,
  badge: null,
  sets: null,
  seen: null,         // what we've already reacted to (xp ids, achievements, events)
  rtt: new Map(),     // node id -> recent round trips this session
  game: localStorage.getItem('netrun-game') !== 'off', // XP, rank, objectives, achievements
  view: ['all', 'local', 'tailnet'].includes(localStorage.getItem('netrun-view')) ? localStorage.getItem('netrun-view') : 'all',
  traffic: new Map(),  // node id -> { up, down } bytes per second, measured
  trafficTotal: null,  // the LAN interface as a whole
  trafficRouter: null, // which subject is the router
};

const MIN_RATE = 64;
const rate = (b) => `${bytes(b)}/s`;
function trafficText(r) {
  if (!r || r.up + r.down < MIN_RATE) return 'Quiet';
  return `${rate(r.down)} in, ${rate(r.up)} out`;
}

// Turn the server's per-subject rates into per-node rates on the map.
function applyTraffic(t) {
  const map = new Map();
  const add = (id, l) => {
    const cur = map.get(id) ?? { up: 0, down: 0 };
    map.set(id, { up: cur.up + l.up, down: cur.down + l.down });
  };
  for (const [subject, l] of Object.entries(t.links)) {
    if (subject.startsWith('dev:')) add(nodeIdForSubject(subject.slice(4)), l);
    else if (subject.startsWith('ts:')) add(nodeIdForSubject(subject), l);
    else if (subject.startsWith('ctr:')) { add(subject, l); add('virt', l); }
  }
  state.traffic = map;
  state.trafficTotal = t.total;
  state.trafficRouter = t.router ? nodeIdForSubject(t.router.slice(4)) : null;
  scope.setTraffic(map);
  renderDossier();
}

const scope = new Scope($('#scope'), { onSelect: select, onHover: hoverTag });

// ------------------------------------------------------------ helpers ----

function nodeIdForSubject(subject) {
  const s = state.snap;
  if (!subject) return 'self';
  if (subject.startsWith('ts:')) {
    const p = s.tailnet?.peers.find((x) => `ts:${x.id}` === subject);
    return p?.lanKey ? `lan:${p.lanKey}` : subject;
  }
  const d = s.devices.find((x) => x.key === subject);
  return d?.self ? 'self' : `lan:${subject}`;
}

function deviceFor(id) {
  const s = state.snap;
  if (id === 'self') return s.devices.find((d) => d.self);
  if (id?.startsWith('lan:')) return s.devices.find((d) => d.key === id.slice(4));
  return null;
}
const peerFor = (id) => (id?.startsWith('ts:') ? state.snap.tailnet?.peers.find((p) => p.id === id.slice(3)) : null);
const peerOfDevice = (d) => (d?.peerId ? (d.self ? state.snap.tailnet?.self : state.snap.tailnet?.peers.find((p) => p.id === d.peerId)) : null);

function exposureOf(ports) {
  const risky = (ports ?? []).filter((p) => describePort(p).warn);
  if (risky.length) return { level: 'high', text: 'Exposed', why: risky.map((p) => `${describePort(p).what} on ${p.port}`).join(', ') };
  if (ports?.length) return { level: 'low', text: 'Open ports, none risky', why: null };
  return { level: 'none', text: 'Nothing open found', why: null };
}

async function post(path, body = {}) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
}

// ------------------------------------------------------------- render ----

function render() {
  const s = state.snap;
  if (!s) return;
  scope.setData(s, { selected: state.selected, expanded: state.expanded, targets: state.targets, targetColor: state.targetColor, view: state.view });
  renderCrawl();
  renderRank();
  renderObjectives();
  renderRoster();
  renderBadges();
  renderDossier();
}

function renderCrawl() {
  const cr = state.snap.crawler;
  const el = $('#crawl');
  let text;
  if (!cr) text = '';
  else if (cr.paused) text = 'Crawler paused.';
  else if (cr.current) {
    const c = cr.current;
    const what = c.identifying ? 'identifying new ports' : c.kind === 'common' ? 'common ports' : c.kind === 'top1000' ? 'top 1,000 ports' : c.kind === 'recheck' ? 'rechecking open ports' : `ports ${esc(c.range ?? '')}`;
    text = `Crawler on <b>${esc(c.label)}</b>, ${what}${c.identifying ? '' : `, ${Math.round(c.progress ?? 0)}%`}`;
  } else text = `Crawler idle. ${cr.explored} of ${cr.targets} nodes fully explored.`;
  el.innerHTML = `${text}<button type="button" class="chip linkish" data-act="crawl">${cr?.paused ? 'Resume' : 'Pause'}</button>`;
}

function renderRank() {
  const p = state.snap.progress;
  const span = Math.max(1, p.nextXp - p.levelXp);
  const filled = Math.round(((p.xp - p.levelXp) / span) * 24);
  $('#rank').innerHTML = `
    <div class="rank-level"><span class="rank-num">${p.level}</span>
      <div><div class="rank-title">${esc(p.rank)}</div><div class="rank-sub">Level ${p.level}</div></div></div>
    <div class="xpbar" role="img" aria-label="${n(p.xp - p.levelXp)} of ${n(span)} XP to level ${p.level + 1}">${Array.from({ length: 24 }, (_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`).join('')}</div>
    <div class="xpline"><span><b>${n(p.xp)}</b> XP</span><span>${n(p.nextXp - p.xp)} to level ${p.level + 1}</span></div>`;
}

function renderObjectives() {
  const list = state.snap.progress.objectives;
  if (state.objective && !list.some((o) => o.id === state.objective)) { state.objective = null; state.targets = new Set(); }
  $('#objectives').innerHTML = list.length
    ? list.map((o) => `<li><button type="button" class="obj ${esc(o.id)}" data-obj="${esc(o.id)}" aria-pressed="${state.objective === o.id}">
        <span class="obj-text">${esc(o.text)}</span><span class="obj-xp">+${n(o.xp)} XP</span>
        <span class="obj-hint">${esc(o.hint)}</span></button></li>`).join('')
    : '<li class="obj-done">Nothing left to do. The crawler keeps watching for changes.</li>';
}

function rosterRow(id, code, name, meta, cls) {
  return `<button type="button" class="node-row ${cls}" data-sel="${esc(id)}" ${state.selected === id ? 'aria-current="true"' : ''}>
    <span class="code">${esc(code)}</span><span class="nm">${esc(name)}</span><span class="ms">${esc(meta)}</span></button>`;
}

function renderRoster() {
  const s = state.snap;
  // Machines on both networks stay listed in either view.
  const local = s.devices.filter((d) => state.view !== 'tailnet' || d.peerId).map((d) => {
    const id = d.self ? 'self' : `lan:${d.key}`;
    const ex = exposureOf(d.ports).level === 'high';
    const meta = d.self ? 'you' : !d.online ? ago(d.lastSeen) : d.rtt != null ? ms(d.rtt) : 'quiet';
    return rosterRow(id, CODES[d.type] ?? '???', d.label, meta, [ex && 'exposed', !d.online && 'off'].filter(Boolean).join(' '));
  });
  const peers = (state.view === 'local' ? [] : s.tailnet?.peers ?? []).filter((p) => !p.lanKey).map((p) => {
    const relayed = p.online && p.ping?.path === 'derp';
    const meta = !p.online ? 'offline' : p.ping?.ms != null ? `${ms(p.ping.ms)}${relayed ? ` ${p.ping.via}` : ''}` : 'no reply';
    const ex = exposureOf(p.ports).level === 'high';
    return rosterRow(`ts:${p.id}`, CODES[p.type] ?? '???', p.label, meta, [relayed && 'trace', ex && 'exposed', !p.online && 'off'].filter(Boolean).join(' '));
  });
  $('#roster').innerHTML = `
    <div class="roster-group"><h3>${state.view === 'tailnet' ? `On the tailnet and on ${s.host.cidr ?? 'this network'}` : `Local, ${s.host.cidr ?? 'no network'}`}</h3>${local.join('')}</div>
    ${peers.length ? `<div class="roster-group"><h3>Tailnet only</h3>${peers.join('')}</div>` : ''}`;
}

function initials(name) {
  return name.split(/\s+/).filter((w) => !/^(the|a|of)$/i.test(w)).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

function renderBadges() {
  const list = state.snap.progress.achievements;
  const got = list.filter((a) => a.unlockedAt).length;
  $('#badge-count').textContent = `${got} of ${list.length}`;
  const pick = list.find((a) => a.id === state.badge);
  $('#badges').innerHTML = list.map((a) => `<button type="button" class="badge${a.unlockedAt ? ' got' : ''}" data-badge="${esc(a.id)}"
      aria-label="${esc(a.name)}${a.unlockedAt ? ', unlocked' : ', locked'}" title="${esc(a.name)}">${esc(initials(a.name))}</button>`).join('')
    + `<p class="badge-detail" style="grid-column:1/-1">${pick
      ? `<b>${esc(pick.name)}</b>. ${esc(pick.desc)} ${pick.unlockedAt ? `Unlocked ${ago(pick.unlockedAt)}.` : `Locked, worth ${pick.xp} XP.`}`
      : 'Pick a badge to see what it takes.'}</p>`;
}

// ------------------------------------------------------------ dossier ----

const fact = (k, v, cls = '') => (v == null || v === '' ? '' : `<dt>${esc(k)}</dt><dd class="${cls}">${v}</dd>`);

function callsignBlock(label, target) {
  if (state.renaming && target) {
    return `<form class="rename" data-rename='${esc(JSON.stringify(target))}'>
      <label class="sr-only" for="rename-input" hidden>Name</label>
      <input id="rename-input" name="name" value="${esc(label)}" maxlength="60" autocomplete="off" aria-label="Name">
      <button class="chip" type="submit">Save name</button></form>`;
  }
  return `<div class="callsign-row"><h2 class="callsign" id="callsign" data-text="${esc(label)}">${esc(label)}</h2>
    ${target ? '<button type="button" class="chip" data-act="rename">Rename</button>' : ''}</div>`;
}

function portsBlock(info, t) {
  const cov = info.coverage;
  const attrs = `data-kind="${t.kind}" data-key="${esc(t.key)}"`;
  let html = `<h3>Port space <small>${n(cov.checked)} of ${n(cov.total)} checked</small></h3>
    <div class="portspace-wrap"><canvas class="portspace" id="portspace" aria-label="Map of all 65,535 ports: ${info.ports.length} open, ${n(cov.checked)} checked"></canvas></div>
    <div class="portspace-key"><span><i class="k-unknown"></i>Not checked</span><span><i class="k-clear"></i>Closed</span><span><i class="k-open"></i>Open</span><span><i class="k-ice"></i>Risky</span><span><i class="k-scan"></i>Being checked</span></div>
    <p class="portspace-tip" id="portspace-tip">${cov.active ? `Crawler is here now, ${Math.round(cov.active.progress ?? 0)}% through this step.` : 'Point at the grid to read a port.'}</p>`;

  html += `<h3>Open ports <small>${info.ports.length}</small></h3>`;
  if (info.ports.length || info.closedPorts.length) {
    html += `<ul class="ports">${info.ports.map((p) => {
      const d = describePort(p);
      const host = t.ip?.includes(':') ? `[${t.ip}]` : t.ip;
      const link = d.web ? `<a href="${d.web}://${esc(host)}:${p.port}/" target="_blank" rel="noopener noreferrer">Open</a>` : '';
      const detail = [p.product, p.extra].filter(Boolean).join(', ');
      return `<li class="${d.warn ? 'ice' : ''}"><span class="pn">${p.port}</span><span><span class="pw">${esc(d.what)}</span>${link}
        ${detail ? `<span class="pd">${esc(detail)}</span>` : ''}${d.warn ? `<span class="px">${esc(d.warn)}</span>` : ''}
        <span class="pd">${p.justOpened ? 'Opened' : 'Open since'} ${ago(p.firstSeen)}</span></span></li>`;
    }).join('')}${info.closedPorts.map((p) => `<li class="closed"><span class="pn">${p.port}</span><span><span class="pw">${esc(describePort(p).what)}</span><span class="pd">Closed ${ago(p.closedAt)}</span></span></li>`).join('')}</ul>`;
  } else {
    html += `<p class="muted">${cov.checked ? 'None found on the ports checked so far.' : 'Nothing checked yet. The crawler will get here, or scan now.'}</p>`;
  }

  if (info.portScan) {
    const pct = info.portScan.progress?.percent ?? 0;
    html += `<div class="progress-line"><progress max="100" value="${pct}" aria-label="Scan progress"></progress>
      ${info.portScan.depth === 'full' ? 'Scanning all ports' : 'Scanning common ports'}, ${Math.round(pct)}%
      <button type="button" class="chip" data-act="ports-cancel" ${attrs}>Stop scan</button></div>`;
  } else {
    html += `<div class="actions">
      <button type="button" class="chip" data-act="ports" data-depth="quick" ${attrs} ${t.online ? '' : 'disabled'}>Scan common ports</button>
      <button type="button" class="chip" data-act="ports" data-depth="full" ${attrs} ${t.online ? '' : 'disabled'}>Scan all ports</button></div>`;
  }
  return html;
}

function exposureBlock(ports) {
  const e = exposureOf(ports);
  return `<div class="exposure ${e.level}"><span class="segs"><i></i><i></i><i></i></span>${esc(e.text)}</div>
    ${e.why ? `<p class="exposure-why">${esc(e.why)}</p>` : ''}`;
}

function sparkBlock(id) {
  const h = state.rtt.get(id);
  if (!h || h.length < 2) return '';
  return `<h3>Round trip <small>this session</small></h3><canvas class="spark" id="spark" data-id="${esc(id)}"></canvas>`;
}

function historyBlock(subjects) {
  const ev = state.snap.events.filter((e) => subjects.includes(e.subject)).slice(0, 8);
  if (!ev.length) return '';
  return `<h3>History</h3><ol class="hist">${ev.map((e) => `<li><span>${esc(e.text)}</span><time>${ago(e.at)}</time></li>`).join('')}</ol>`;
}

function pathText(p) {
  if (!p.online) return { text: p.lastSeen ? `Offline, last seen ${ago(p.lastSeen)}` : 'Offline', cls: '' };
  if (p.ping?.path === 'derp') return { text: `Relayed through ${esc(state.snap.derp.find((r) => r.code === p.ping.via)?.name ?? p.ping.via)}, ${ms(p.ping.ms)}`, cls: 'trace' };
  if (p.ping?.path === 'direct') return { text: `Direct to ${esc(p.ping.via)}, ${ms(p.ping.ms)}`, cls: 'hotv' };
  if (p.ping?.failed) return { text: 'Doesn’t answer tailscale ping', cls: '' };
  return { text: p.curAddr ? `Direct to ${esc(p.curAddr)}` : 'Measuring', cls: '' };
}

function tailnetFacts(p) {
  const path = pathText(p);
  return fact('Tailnet path', path.text, path.cls)
    + fact('Tailnet name', esc(p.dnsName || p.hostName))
    + fact('Tailnet IP', esc(p.ips?.[0] ?? ''))
    + fact('OS', esc(OS_NAMES[p.os] ?? p.os))
    + fact('Owner', p.user ? esc(p.user) : null)
    + (p.exitNodeOption ? fact('Exit node', p.exitNode ? 'In use' : 'Available') : '')
    + (p.self ? '' : fact('Traffic', `${bytes(p.rx)} in, ${bytes(p.tx)} out`))
    + (p.keyExpiry ? fact('Key expires', until(p.keyExpiry)) : '');
}

function dossierDevice(d) {
  const id = d.self ? 'self' : `lan:${d.key}`;
  const peer = peerOfDevice(d);
  const why = d.self ? 'This computer. Everything is measured from here.'
    : d.type === 'unknown' ? 'Unknown device. No identifying clues yet; a port scan may help.'
    : `${TYPE_NAMES[d.type] ?? 'Device'}. Guessed because it ${d.why.join(' and ')}.`;
  return `<button type="button" class="back" data-sel="">All nodes</button>
    ${callsignBlock(d.label, d.self ? null : { kind: 'device', key: d.key })}
    <p class="typeline"><span class="code">${CODES[d.type] ?? '???'}</span> ${esc(why)}</p>
    ${exposureBlock(d.ports)}
    <dl class="facts">
      ${d.self ? '' : fact('Round trip', d.online ? (d.rtt != null ? ms(d.rtt) : 'No ping reply') : `Gone quiet, last seen ${ago(d.lastSeen)}`, 'hotv')}
      ${d.self ? fact('Traffic now', state.trafficTotal ? `${trafficText(state.trafficTotal)} on ${esc(state.snap.host.iface ?? 'the network')}` : null)
        : fact(id === state.trafficRouter ? 'Traffic now, including everything leaving your network' : 'Traffic with you now', trafficText(state.traffic.get(id)))}
      ${fact('Address', esc(d.ip))}
      ${fact('MAC', d.mac ? `${esc(d.mac)}${d.randomMac ? ' (private)' : ''}` : null)}
      ${fact('Made by', d.vendor ? esc(d.vendor) : null)}
      ${fact('Hostname', d.hostname ? esc(d.hostname) : null)}
      ${d.self ? '' : fact('First seen', ago(d.firstSeen))}
      ${peer ? tailnetFacts(peer) : ''}
    </dl>
    ${d.services.length ? `<h3>Announces</h3><p class="muted">${d.services.map((x) => esc(serviceName(x.type))).join(', ')}</p>` : ''}
    ${sparkBlock(id)}
    ${portsBlock(d, { kind: 'device', key: d.key, ip: d.ip, online: d.online })}
    ${historyBlock([d.key, peer ? `ts:${peer.id}` : null].filter(Boolean))}`;
}

function dossierPeer(p) {
  return `<button type="button" class="back" data-sel="">All nodes</button>
    ${callsignBlock(p.label, { kind: 'peer', key: p.id })}
    <p class="typeline"><span class="code">${CODES[p.type] ?? '???'}</span> ${esc(OS_NAMES[p.os] ?? p.os)} machine on your tailnet.</p>
    ${exposureBlock(p.ports)}
    <dl class="facts">${fact('Traffic with you now', trafficText(state.traffic.get(`ts:${p.id}`)))}${tailnetFacts(p)}</dl>
    ${sparkBlock(`ts:${p.id}`)}
    ${portsBlock(p, { kind: 'peer', key: p.id, ip: p.ips?.[0], online: p.online })}
    ${historyBlock([`ts:${p.id}`])}`;
}

function dossierDerp(r) {
  const relaying = (state.snap.tailnet?.peers ?? []).filter((p) => p.online && p.ping?.path === 'derp' && p.ping.via === r.code);
  return `<button type="button" class="back" data-sel="">All nodes</button>
    <h2 class="callsign">${esc(r.name)}</h2>
    <p class="typeline"><span class="code">${esc(r.code)}</span> Tailscale relay city. Traffic detours through here when two machines can’t connect directly.</p>
    <dl class="facts">
      ${fact('Round trip', r.latency != null ? ms(r.latency) : 'Not measured', 'hotv')}
      ${fact('Your home relay', r.preferred ? 'Yes' : 'No')}
      ${fact('Relaying now', relaying.length ? relaying.map((p) => esc(p.label)).join(', ') : 'Nothing', relaying.length ? 'trace' : '')}
    </dl>`;
}

function dossierVirtual() {
  const v = state.snap.virtual;
  const nets = v.docker.filter((x) => x.containers.length);
  return `<button type="button" class="back" data-sel="">All nodes</button>
    <h2 class="callsign">Virtual networks</h2>
    <p class="typeline">Networks that live inside ${esc(state.snap.host.hostname)}. Packets here never leave the machine.</p>
    <dl class="facts">
      ${nets.map((x) => x.containers.map((c) => fact(c.name, `${esc(c.ip)}${c.rtt != null ? `, ${ms(c.rtt)}` : ''} on ${esc(x.project ?? x.name)}`)).join('')).join('')}
      ${v.vpns.filter((x) => x.up && x.ip).map((x) => fact(x.name, `VPN tunnel, ${esc(x.ip)}`)).join('')}
    </dl>`;
}

function dossierSummary() {
  const s = state.snap;
  const online = s.devices.filter((d) => d.online).length;
  const peersOn = (s.tailnet?.peers ?? []).filter((p) => p.online).length;
  const allPorts = [...s.devices.flatMap((d) => d.ports), ...(s.tailnet?.peers ?? []).filter((p) => !p.lanKey).flatMap((p) => p.ports ?? [])];
  const risky = allPorts.filter((p) => describePort(p).warn).length;
  const nc = s.netcheck;
  return `<div class="summary">
    <h2 class="callsign">${esc(s.host.hostname)}</h2>
    <p class="typeline">You are here: ${esc(s.host.ip ?? '')} on ${esc(s.host.cidr ?? 'no network')}${s.tailnet ? `, and ${esc(s.tailnet.magicDNS ?? '')} on the tailnet` : ''}.</p>
    <div class="stats">
      <div><span class="big">${online}</span><small>local nodes up</small></div>
      <div><span class="big">${peersOn}</span><small>tailnet nodes up</small></div>
      <div><span class="big" style="${risky ? 'color:var(--ice)' : ''}">${risky}</span><small>risky ports</small></div>
    </div>
    <p style="margin-top:18px">${n(allPorts.length)} open ports mapped so far.</p>
    ${state.trafficTotal ? `<p>Traffic on ${esc(s.host.iface ?? 'your network')} now: ${trafficText(state.trafficTotal)}.</p>` : ''}
    ${nc ? `<p class="muted">${nc.mappingVariesByDestIP ? 'Your router uses a hard NAT, so some tailnet links may need a relay.' : 'Your router’s NAT is friendly to direct links.'} Nearest relay: ${esc(s.derp.find((r) => r.preferred)?.name ?? 'unknown')}.</p>` : ''}
    <p class="muted" style="margin-top:18px">Pick a node on the scope or in the list to open its dossier.</p>
  </div>`;
}

let lastDossier = '';
function renderDossier() {
  const id = state.selected;
  let html;
  if (!id) html = dossierSummary();
  else if (id === 'self' || id.startsWith('lan:')) { const d = deviceFor(id); html = d ? dossierDevice(d) : null; }
  else if (id.startsWith('ts:')) { const p = peerFor(id); html = p ? dossierPeer(p) : null; }
  else if (id.startsWith('derp:')) { const r = state.snap.derp.find((x) => x.code === id.slice(5)); html = r ? dossierDerp(r) : null; }
  else html = dossierVirtual();
  html ??= `<button type="button" class="back" data-sel="">All nodes</button><p class="muted">That node has left the map.</p>`;

  const typing = state.renaming && document.activeElement?.id === 'rename-input';
  if (typing || html === lastDossier) { drawDossierCanvases(); return; }
  const el = $('#dossier');
  const keep = el.contains(document.activeElement) ? document.activeElement.dataset.act ?? document.activeElement.dataset.sel : null;
  el.innerHTML = lastDossier = html;
  if (keep != null) el.querySelector(`[data-act="${CSS.escape(keep)}"], [data-sel="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
  drawDossierCanvases();
}

function currentPortInfo() {
  const id = state.selected;
  const d = deviceFor(id);
  if (d) return d;
  return peerFor(id);
}

function drawDossierCanvases() {
  const cv = $('#portspace');
  const info = currentPortInfo();
  if (cv && info && state.sets) drawPortspace(cv, info, state.sets);
  const sp = $('#spark');
  if (sp) drawSpark(sp, state.rtt.get(sp.dataset.id) ?? []);
}

function drawSpark(cv, hist) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const vals = hist.map((h) => h.v);
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  const x = (i) => (i / Math.max(1, vals.length - 1)) * (r.width - 40);
  const y = (v) => r.height - 4 - ((v - min) / (max - min || 1)) * (r.height - 10);
  ctx.strokeStyle = '#FFB000';
  ctx.lineWidth = 1.4;
  ctx.shadowColor = 'rgba(255,176,0,0.7)';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  vals.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#FFE7B0';
  ctx.font = '11px "Departure Mono", monospace';
  ctx.fillText(ms(vals.at(-1)), r.width - 36, y(vals.at(-1)) + 4);
}

// ------------------------------------------------------- live reactions ----

function trackRtt(s) {
  const push = (id, v) => {
    if (v == null) return;
    const h = state.rtt.get(id) ?? [];
    if (h.length && h.at(-1).at === s.lan.at && h.at(-1).v === v) return;
    h.push({ v, at: s.lan.at });
    if (h.length > 60) h.shift();
    state.rtt.set(id, h);
  };
  for (const d of s.devices) if (!d.self) push(`lan:${d.key}`, d.rtt);
  for (const p of s.tailnet?.peers ?? []) if (!p.lanKey && p.ping?.ms != null) push(`ts:${p.id}`, p.ping.ms);
}

function react(prev, s) {
  if (!state.seen) {
    state.seen = {
      xp: Math.max(0, ...s.progress.recent.map((r) => r.id)),
      ach: new Set(s.progress.achievements.filter((a) => a.unlockedAt).map((a) => a.id)),
      ev: s.events[0]?.at ?? '',
    };
    showFeed(s, false);
    return;
  }
  // New XP: float it from the node that earned it.
  const fresh = s.progress.recent.filter((r) => r.id > state.seen.xp).reverse();
  for (const r of fresh) {
    if (state.game) scope.floatText(nodeIdForSubject(r.subject), `+${r.amount} XP`);
    state.seen.xp = Math.max(state.seen.xp, r.id);
  }
  if (fresh.length && state.game) play('xp');

  // New events: discoveries ping, risky ports chill.
  const newEvents = s.events.filter((e) => e.at > state.seen.ev);
  for (const e of newEvents.reverse()) {
    const id = nodeIdForSubject(e.subject);
    if (e.kind === 'new' || e.kind === 'back' || e.kind === 'online') { scope.ping(id); play('discover'); }
    if (e.kind === 'port-open') {
      const portNum = Number(e.text.match(/^Port (\d+)/)?.[1]);
      const risky = describePort({ port: portNum }).warn;
      scope.ping(id, risky ? '#8FDCFF' : '#FFB000');
      play(risky ? 'ice' : 'discover');
    }
    if (e.kind === 'left' || e.kind === 'offline' || e.kind === 'port-closed') play('lost');
  }
  if (s.events[0]) state.seen.ev = s.events[0].at;

  // Achievements: a banner with a one-time glitch reveal.
  for (const a of s.progress.achievements) {
    if (a.unlockedAt && !state.seen.ach.has(a.id)) {
      state.seen.ach.add(a.id);
      if (state.game) showUnlock(a);
    }
  }
  if (fresh.length || newEvents.length) showFeed(s, true);
}

let unlockTimer;
function showUnlock(a) {
  const el = $('#unlock');
  el.innerHTML = `<small>Achievement unlocked, +${a.xp} XP</small><strong class="glitch" data-text="${esc(a.name)}">${esc(a.name)}</strong><span>${esc(a.desc)}</span>`;
  el.hidden = false;
  play('unlock');
  clearTimeout(unlockTimer);
  unlockTimer = setTimeout(() => { el.hidden = true; }, 5200);
}

function feedItems(s) {
  const ev = s.events.map((e) => ({ at: e.at, text: e.text, cls: e.kind === 'port-open' && describePort({ port: Number(e.text.match(/^Port (\d+)/)?.[1]) }).warn ? 'ice' : '' }));
  if (!state.game) return ev.filter((_, i) => s.events[i].kind !== 'achievement');
  // An achievement shows up as an event and as an XP award; fold the XP into
  // the event so it reads as one line.
  const byText = new Map(ev.map((e) => [e.text, e]));
  const xp = [];
  for (const r of s.progress.recent) {
    const ach = r.reason.match(/^Achievement: (.+)$/);
    const match = ach && byText.get(`Achievement unlocked: ${ach[1]}`);
    if (match) { match.xp = r.amount; match.cls = 'xp'; } else xp.push({ at: r.at, text: r.reason, xp: r.amount, cls: 'xp' });
  }
  return [...ev, ...xp].sort((a, b) => b.at.localeCompare(a.at));
}

function showFeed(s, animate) {
  const top = feedItems(s)[0];
  const el = $('#feed-line');
  if (!top) { el.textContent = 'Watching your network.'; return; }
  el.classList.remove('typing');
  el.innerHTML = `<time>${ago(top.at)}</time>${top.xp ? `<span class="xp">+${top.xp} XP</span>` : ''}<span class="txt">${esc(top.text)}</span>`;
  if (animate) { void el.offsetWidth; el.classList.add('typing'); }
  if (!$('#log').hidden) renderLog();
}

function renderLog() {
  $('#log-list').innerHTML = feedItems(state.snap).slice(0, 120).map((i) =>
    `<li class="${i.cls}"><time>${ago(i.at)}</time><span>${i.xp ? `+${i.xp} XP. ` : ''}${esc(i.text)}</span></li>`).join('');
}

// ------------------------------------------------------------- events ----

function select(id) {
  if (id === 'virt' || id?.startsWith('ctr:') || id?.startsWith('vpn:')) state.expanded = true;
  if (id === 'virt' && state.selected === 'virt') { state.expanded = false; id = null; }
  state.selected = id || null;
  state.renaming = false;
  play('select');
  render();
  $('#dossier').scrollTop = 0;
  // Glitch the callsign once when a dossier opens.
  const cs = $('#callsign');
  if (cs && id) { cs.classList.add('glitch'); setTimeout(() => cs.classList.remove('glitch'), 800); }
}

function hoverTag(node, evt) {
  const tag = $('#hover-tag');
  if (!node || !evt) { tag.hidden = true; return; }
  let text = `<b>${esc(node.label)}</b>`;
  if (node.kind === 'derp') text += `<br>Relay city, ${node.data.region.latency != null ? ms(node.data.region.latency) : 'not measured'}`;
  else if (node.kind === 'lan' || node.kind === 'self' || node.kind === 'peer') {
    const ex = nodeExposure(node);
    text += `<br>${esc(TYPE_NAMES[node.type] ?? 'Device')}${node.rtt != null ? `, ${ms(node.rtt)}` : ''}`;
    if (ex.open) text += `<br>${ex.open} open port${ex.open === 1 ? '' : 's'}${ex.risky.length ? `, ${ex.risky.length} risky` : ''}`;
    const tr = state.traffic.get(node.id);
    if (node.kind !== 'self' && tr && tr.up + tr.down >= MIN_RATE) text += `<br>${trafficText(tr)}`;
  } else if (node.sub) text += `<br>${esc(node.sub)}`;
  tag.innerHTML = text;
  tag.hidden = false;
  const r = $('.scope-wrap').getBoundingClientRect();
  tag.style.left = `${Math.min(evt.clientX - r.left + 16, r.width - tag.offsetWidth - 8)}px`;
  tag.style.top = `${Math.min(evt.clientY - r.top + 16, r.height - tag.offsetHeight - 8)}px`;
}

document.addEventListener('click', async (e) => {
  const sel = e.target.closest('[data-sel]');
  if (sel) return select(sel.dataset.sel);

  const obj = e.target.closest('[data-obj]');
  if (obj) {
    const o = state.snap.progress.objectives.find((x) => x.id === obj.dataset.obj);
    if (state.objective === o.id) { state.objective = null; state.targets = new Set(); }
    else {
      state.objective = o.id;
      state.targets = new Set(o.targets.map((t) => (t.startsWith('lan:') && deviceFor(t)?.self ? 'self' : t)));
      state.targetColor = o.id === 'harden' ? '#8FDCFF' : '#FFE7B0';
      if (o.targets.length === 1) state.selected = [...state.targets][0];
    }
    play('select');
    return render();
  }

  const badge = e.target.closest('[data-badge]');
  if (badge) { state.badge = state.badge === badge.dataset.badge ? null : badge.dataset.badge; play('tick'); return renderBadges(); }

  const act = e.target.closest('[data-act]');
  if (!act) return;
  const a = act.dataset.act;
  if (a === 'crawl') await post('/api/crawler', { paused: !state.snap.crawler?.paused });
  if (a === 'rename') { state.renaming = true; renderDossier(); $('#rename-input')?.focus(); $('#rename-input')?.select(); }
  if (a === 'ports') {
    document.querySelectorAll('[data-act="ports"]').forEach((b) => { b.disabled = true; });
    play('select');
    await post('/api/ports', { kind: act.dataset.kind, key: act.dataset.key, depth: act.dataset.depth });
  }
  if (a === 'ports-cancel') await post('/api/ports/cancel', { kind: act.dataset.kind, key: act.dataset.key });
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-rename]');
  if (!form) return;
  e.preventDefault();
  const t = JSON.parse(form.dataset.rename);
  state.renaming = false;
  await post('/api/name', { ...t, name: form.elements.name.value });
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (state.renaming) { state.renaming = false; renderDossier(); return; }
  if (!$('#log').hidden) { $('#log').hidden = true; $('#feed-open').setAttribute('aria-expanded', 'false'); return; }
  if (!e.target.closest('input')) select(null);
});

// Pointing at the port grid reads out that port.
document.addEventListener('pointermove', (e) => {
  if (e.target.id !== 'portspace') return;
  const info = currentPortInfo();
  const port = portAt(e.target, e);
  $('#portspace-tip').textContent = info ? describeCell(port, info, state.sets) : '';
});

// Hovering a roster row lights the node on the scope.
$('#roster').addEventListener('pointerover', (e) => {
  const row = e.target.closest('[data-sel]');
  scope.setHover(row?.dataset.sel || null);
});
$('#roster').addEventListener('pointerleave', () => scope.setHover(null));

function syncView() {
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
}
document.querySelector('.views').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b || b.dataset.view === state.view) return;
  state.view = b.dataset.view;
  localStorage.setItem('netrun-view', state.view);
  syncView();
  play('select');
  render();
  // If the open dossier's node isn't in this view, go back to the overview.
  if (state.selected && !scope.byId.has(state.selected)) select(null);
});
syncView();

function syncGame() {
  document.body.classList.toggle('no-game', !state.game);
  $('#game').textContent = state.game ? 'Hide game' : 'Show game';
}
$('#game').addEventListener('click', () => {
  state.game = !state.game;
  localStorage.setItem('netrun-game', state.game ? 'on' : 'off');
  if (!state.game) { state.objective = null; state.targets = new Set(); $('#unlock').hidden = true; }
  syncGame();
  play('select');
  render();
  if (state.snap) showFeed(state.snap, false);
});
syncGame();

$('#sound').addEventListener('click', () => {
  sound.set(!sound.enabled);
  syncSound();
});
function syncSound() {
  $('#sound').setAttribute('aria-pressed', String(sound.enabled));
  $('#sound').textContent = sound.enabled ? 'Sound on' : 'Sound off';
}
syncSound();

$('#feed-open').addEventListener('click', () => {
  const log = $('#log');
  log.hidden = !log.hidden;
  $('#feed-open').setAttribute('aria-expanded', String(!log.hidden));
  if (!log.hidden) renderLog();
});
$('#log-close').addEventListener('click', () => { $('#log').hidden = true; $('#feed-open').setAttribute('aria-expanded', 'false'); });
$('#unlock').addEventListener('click', () => { $('#unlock').hidden = true; });
$('#zoom-in').addEventListener('click', () => { scope.zoom(1.4); scope.kick(); });
$('#zoom-out').addEventListener('click', () => { scope.zoom(1 / 1.4); scope.kick(); });
$('#zoom-fit').addEventListener('click', () => { scope.fit(); scope.kick(); });

// --------------------------------------------------------------- live ----

loadPortsets().then((sets) => { state.sets = sets; drawDossierCanvases(); });

function connect() {
  const es = new EventSource('/api/stream');
  es.addEventListener('traffic', (e) => { if (state.snap) applyTraffic(JSON.parse(e.data)); });
  es.addEventListener('snapshot', (e) => {
    const prev = state.snap;
    state.snap = JSON.parse(e.data);
    trackRtt(state.snap);
    render();
    react(prev, state.snap);
  });
  es.onerror = () => { $('#crawl').textContent = 'Lost the link to the Roundtrip server. Retrying…'; };
}
connect();
setInterval(() => { if (state.snap) showFeed(state.snap, false); }, 30_000);
