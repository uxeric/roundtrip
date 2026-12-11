import { MapView } from './map.js';
import { renderPanel } from './panel.js';
import { TYPE_NAMES } from './glyphs.js';
import { esc, ago, ms, OS_NAMES } from './util.js';

const $ = (s) => document.querySelector(s);
const panel = $('#panel');
const tooltip = $('#tooltip');
const status = $('#scan-status');

const state = {
  snap: null,
  selected: null,
  expanded: false,
  renaming: false,
  editingHome: false,
  filters: { lan: true, tailnet: true, relays: true, offline: true },
};

let lastPanel = '';

const map = new MapView($('#map'), {
  onSelect: select,
  onHover: showTooltip,
});

function select(id) {
  if (id === 'virt' || id?.startsWith('ctr:') || id?.startsWith('vpn:')) state.expanded = true;
  if (id === 'virt' && state.selected === 'virt') { state.expanded = false; id = null; }
  state.selected = id || null;
  state.renaming = false;
  render();
  panel.scrollTop = 0;
}

function render() {
  const snap = state.snap;
  if (!snap) return;
  map.update(snap, state);
  const typing = state.renaming && document.activeElement?.id === 'rename-input';
  const html = renderPanel(snap, state);
  if (!typing && html !== lastPanel) {
    // Live updates shouldn't steal keyboard focus from the panel.
    const active = panel.contains(document.activeElement) ? document.activeElement : null;
    const key = active && (active.dataset.select ?? (active.dataset.action ? `a:${active.dataset.action}` : null));
    panel.innerHTML = lastPanel = html;
    if (key != null) {
      const sel = key.startsWith('a:') ? `[data-action="${key.slice(2)}"]` : `[data-select="${CSS.escape(key)}"]`;
      panel.querySelector(sel)?.focus({ preventScroll: true });
    }
  }
  renderStatus();
  renderBearing();
  renderCrawl();
}

const PHASE_SHORT = { common: 'common ports', top1000: 'top 1,000 ports', sweep: 'ports', recheck: 'open ports again' };

function renderCrawl() {
  const cr = state.snap?.crawler;
  const el = $('#crawl-status');
  if (!cr) { el.innerHTML = ''; return; }
  let text;
  if (cr.paused) text = 'Port exploring is paused.';
  else if (cr.current) {
    const c = cr.current;
    text = c.identifying
      ? `Identifying new ports on ${esc(c.label)}`
      : `Exploring ${esc(c.label)}: ${PHASE_SHORT[c.kind]}${c.range ? ` ${esc(c.range)}` : ''}, ${Math.round(c.progress ?? 0)}%`;
  } else if (cr.targets && cr.explored === cr.targets) text = 'All ports explored on every device. Rechecking hourly.';
  else text = `Ports fully explored on ${cr.explored} of ${cr.targets} devices.`;
  el.innerHTML = `${text}<button type="button" class="linklike" data-action="crawl-toggle">${cr.paused ? 'Resume' : 'Pause'}</button>`;
}

function renderStatus() {
  const snap = state.snap;
  if (!snap) return;
  const busy = snap.lan.running;
  status.classList.toggle('busy', busy);
  status.textContent = busy ? 'Scanning your network' : snap.lan.at ? `Scanned ${ago(snap.lan.at)}` : 'Waiting for the first scan';
  $('#rescan').disabled = busy;
}

function renderBearing() {
  const el = $('#bearing');
  const h = state.snap?.home;
  if (!h) { el.innerHTML = ''; return; }
  if (state.editingHome) {
    const opts = [...state.snap.derp].sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => `<option value="${r.lat},${r.lon},${esc(r.name)}">${esc(r.name)}</option>`).join('');
    el.innerHTML = `<form id="home-form">
      <label for="home-city">Measure bearings from</label>
      <select id="home-city"><option value="">Pick a city</option>${opts}<option value="custom">My own coordinates</option></select>
      <span id="home-custom" hidden><input id="home-lat" placeholder="lat" inputmode="decimal" aria-label="Latitude"> <input id="home-lon" placeholder="lon" inputmode="decimal" aria-label="Longitude"></span>
      <button class="btn" type="submit">Save</button>
      <button class="linklike" type="button" data-action="home-cancel">Cancel</button>
    </form>`;
    return;
  }
  const why = h.source === 'timezone' ? ', guessed from your time zone' : h.source === 'derp' ? ', your nearest relay' : '';
  el.innerHTML = `Directions to relay cities are measured from ${esc(h.label)}${why}. <button type="button" class="linklike" data-action="home-edit">Change</button>`;
}

function showTooltip(id, evt) {
  const n = id && map.nodeById(id);
  if (!n || !evt) { tooltip.hidden = true; return; }
  let text = '';
  if (n.kind === 'derp') {
    const r = n.data.region;
    text = `<b>${esc(r.name)}</b><br>Tailscale relay, ${r.latency != null ? `${ms(r.latency)} round trip` : 'not measured'}`;
  } else if (n.kind === 'lan' || n.kind === 'self') {
    const d = n.data.device;
    if (!d) return;
    const open = d.ports?.length ?? 0;
    text = `<b>${esc(d.label)}</b><br>${esc(TYPE_NAMES[d.type] ?? '')} at ${esc(d.ip)}${n.data.peer ? '<br>Also on your tailnet' : ''}${open ? `<br>${open} open port${open === 1 ? '' : 's'}` : ''}`;
  } else if (n.kind === 'peer') {
    const p = n.data.peer;
    text = `<b>${esc(p.label)}</b><br>${esc(OS_NAMES[p.os] ?? p.os)} on your tailnet, ${esc(p.ips[0] ?? '')}`;
  } else {
    text = `<b>${esc(n.label)}</b><br>${esc(n.sub)}`;
  }
  tooltip.innerHTML = text;
  tooltip.hidden = false;
  const x = Math.min(evt.clientX + 16, innerWidth - tooltip.offsetWidth - 8);
  const y = Math.min(evt.clientY + 18, innerHeight - tooltip.offsetHeight - 8);
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

async function post(path, body = {}) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
}

// -------------------------------------------------------------- events ----

panel.addEventListener('click', async (e) => {
  const sel = e.target.closest('[data-select]');
  if (sel) return select(sel.dataset.select);
  const act = e.target.closest('[data-action]');
  if (!act) return;
  const a = act.dataset.action;
  if (a === 'rename') {
    state.renaming = true;
    render();
    const input = $('#rename-input');
    input?.focus();
    input?.select();
  }
  if (a === 'ports') {
    panel.querySelectorAll('[data-action="ports"]').forEach((b) => { b.disabled = true; });
    await post('/api/ports', { kind: act.dataset.kind, key: act.dataset.key, depth: act.dataset.depth });
  }
  if (a === 'ports-cancel') await post('/api/ports/cancel', { kind: act.dataset.kind, key: act.dataset.key });
  if (a === 'forget') { await post('/api/forget', { key: act.dataset.key }); select(null); }
});

panel.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-rename-form]');
  if (!form) return;
  e.preventDefault();
  const target = JSON.parse(form.dataset.renameForm);
  const name = form.elements.name.value;
  state.renaming = false;
  await post('/api/name', { ...target, name });
});

panel.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.renaming) { state.renaming = false; render(); }
});

// Hovering a row lights up the same device on the map.
panel.addEventListener('pointerover', (e) => {
  const row = e.target.closest('[data-select]');
  map.hover(row?.dataset.select || null);
});
panel.addEventListener('pointerleave', () => map.hover(null));

$('#legend').addEventListener('change', (e) => {
  const f = e.target.dataset.filter;
  if (f) { state.filters[f] = e.target.checked; render(); }
  if (e.target.id === 'home-city') $('#home-custom').hidden = e.target.value !== 'custom';
});

$('#legend').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (a === 'home-edit') { state.editingHome = true; renderBearing(); $('#home-city')?.focus(); }
  if (a === 'home-cancel') { state.editingHome = false; renderBearing(); }
});

$('#legend').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('#home-city').value;
  let home = null;
  if (v === 'custom') {
    const lat = parseFloat($('#home-lat').value), lon = parseFloat($('#home-lon').value);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      $('#home-lat').focus();
      return;
    }
    home = { lat, lon, label: `${lat.toFixed(2)}, ${lon.toFixed(2)}` };
  } else if (v) {
    const [lat, lon, ...name] = v.split(',');
    home = { lat: Number(lat), lon: Number(lon), label: name.join(',') };
  }
  state.editingHome = false;
  await post('/api/home', { home });
});

$('#rescan').addEventListener('click', () => post('/api/rescan'));
$('#crawl-status').addEventListener('click', (e) => {
  if (e.target.closest('[data-action="crawl-toggle"]')) post('/api/crawler', { paused: !state.snap?.crawler?.paused });
});
$('#zoom-in').addEventListener('click', () => map.zoom(1.4));
$('#zoom-out').addEventListener('click', () => map.zoom(1 / 1.4));
$('#zoom-reset').addEventListener('click', () => map.fit());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !state.renaming && !e.target.closest('input, select')) select(null);
});

// --------------------------------------------------------------- live ----

function connect() {
  const es = new EventSource('/api/stream');
  es.addEventListener('snapshot', (e) => {
    state.snap = JSON.parse(e.data);
    render();
  });
  es.onerror = () => {
    status.classList.remove('busy');
    status.textContent = 'Lost the connection to the Roundtrip server. Retrying…';
  };
}

connect();
setInterval(renderStatus, 15_000);
