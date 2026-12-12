#!/usr/bin/env node
// Roundtrip: a map of your local network and tailnet, placed by round-trip time.
// Run with `node server.js`, then open http://localhost:29417

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './lib/store.js';
import { Scanner } from './lib/scanner.js';
import { Traffic } from './lib/traffic.js';
import { COMMON, TOP1000, CHUNK } from './lib/portsets.js';
import { describePort } from './public/ports.js';
import { Theme, themeCss } from './lib/theme.js';
import { Learn } from './lib/learn/index.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 29417);
const HOST = process.env.HOST ?? '127.0.0.1';

const store = new Store(join(ROOT, 'data'));
const scanner = new Scanner(store);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.json': 'application/json',
};

const clients = new Set();

// Follow the Omarchy theme: check every few seconds, push changes live.
const theme = new Theme();
await theme.refresh();
setInterval(async () => {
  if (!(await theme.refresh())) return;
  const msg = `event: theme\ndata: ${JSON.stringify({ css: themeCss(theme.current), mode: theme.current.mode })}\n\n`;
  for (const res of clients) res.write(msg);
}, 3000);
scanner.on('change', (snap) => {
  const msg = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`;
  for (const res of clients) res.write(msg);
});

// Live traffic, sampled every 2 s while anyone is watching.
const traffic = new Traffic(scanner);
const learn = new Learn(store, scanner, traffic);
let sampling = false;
setInterval(async () => {
  if (!clients.size || sampling) { if (!clients.size) traffic.prev = null; return; }
  sampling = true;
  try {
    const t = await traffic.sample();
    if (t) for (const res of clients) res.write(`event: traffic\ndata: ${JSON.stringify(t)}\n\n`);
  } catch (err) {
    console.error('traffic sample failed:', err.message);
  } finally {
    sampling = false;
  }
}, 2000);

// A small digest for the Omarchy bar widget, so it never pulls the whole map.
function summary() {
  const s = scanner.snapshot();
  const peers = (s.tailnet?.peers ?? []).filter((p) => !p.self);
  const exposed = [];
  const add = (who, ports, seen) => {
    for (const p of ports ?? []) {
      const d = describePort(p);
      const key = `${who}:${p.port}`;
      if (!d.warn || seen.has(key)) continue;
      seen.add(key);
      exposed.push({ who, port: p.port, what: d.what, warn: d.warn, since: p.firstSeen ?? null });
    }
  };
  const seen = new Set();
  for (const d of s.devices) add(d.label, d.ports, seen);
  for (const p of peers) add(p.label, p.ports, seen);
  const devices = s.devices.filter((d) => !d.self);
  const latest = s.events.find((e) => e.kind !== 'achievement') ?? null;
  return {
    at: s.generatedAt,
    cidr: s.host?.cidr ?? null,
    devices: { up: devices.filter((d) => d.online).length, total: devices.length },
    peers: { up: peers.filter((p) => p.online).length, total: peers.length },
    arrivals: devices
      .map((d) => ({ who: d.label, at: d.firstSeen }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, 10),
    exposed,
    scanning: !!s.lan?.running,
    crawler: s.crawler?.current
      ? { paused: !!s.crawler.paused, who: s.crawler.current.label, progress: s.crawler.current.progress ?? null }
      : { paused: !!s.crawler?.paused, who: null, progress: null },
    latest: latest ? { text: latest.text, at: latest.at } : null,
    review: learn.reviewStatus().due,
  };
}

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function body(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw new Error('body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/snapshot') return json(res, 200, scanner.snapshot());
    if (url.pathname === '/api/summary') return json(res, 200, summary());
    // The order the crawler explores ports in, so a client can draw coverage.
    if (url.pathname === '/api/portsets') return json(res, 200, { common: COMMON, top1000: TOP1000, chunk: CHUNK });

    // The learning game. Every change comes from something you did.
    if (req.method === 'GET' && url.pathname === '/api/learn') return json(res, 200, learn.overview());
    if (req.method === 'GET' && url.pathname === '/api/learn/quest') return json(res, 200, await learn.open(url.searchParams.get('id')));
    if (req.method === 'GET' && url.pathname === '/api/learn/review') return json(res, 200, { item: learn.nextReview() });
    if (req.method === 'GET' && url.pathname === '/api/learn/notebook') return json(res, 200, learn.notebook());

    if (url.pathname === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`event: snapshot\ndata: ${JSON.stringify(scanner.snapshot())}\n\n`);
      clients.add(res);
      const ka = setInterval(() => res.write(': keepalive\n\n'), 25_000);
      req.on('close', () => { clients.delete(res); clearInterval(ka); });
      return;
    }

    if (req.method === 'POST') {
      // Only accept writes from our own page.
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'Cross-origin request refused' });
      const b = await body(req);
      if (url.pathname === '/api/rescan') { scanner.scanLan(); scanner.scanTailscale(); return json(res, 202, { ok: true }); }
      if (url.pathname === '/api/ports') {
        const kind = b.kind === 'peer' ? 'peer' : 'device';
        scanner.scanPorts(kind, b.key, b.depth === 'full' ? 'full' : 'quick');
        return json(res, 202, { ok: true });
      }
      if (url.pathname === '/api/ports/cancel') { scanner.cancelPorts(b.kind === 'peer' ? 'peer' : 'device', b.key); return json(res, 200, { ok: true }); }
      if (url.pathname === '/api/crawler') { scanner.crawler.setPaused(!!b.paused); return json(res, 200, { ok: true }); }
      if (url.pathname === '/api/name') return json(res, scanner.rename(b.kind, b.key, b.name) ? 200 : 404, { ok: true });
      if (url.pathname === '/api/forget') return json(res, scanner.forget(b.key) ? 200 : 404, { ok: true });
      if (url.pathname === '/api/home') { scanner.setHome(b.home); return json(res, 200, { ok: true }); }
      if (url.pathname === '/api/learn/start') return json(res, 200, await learn.start(String(b.id), { restart: !!b.restart }));
      if (url.pathname === '/api/learn/answer') return json(res, 200, await learn.answer(String(b.id), b.answer));
      if (url.pathname === '/api/learn/run') return json(res, 200, await learn.run(String(b.id)));
      if (url.pathname === '/api/learn/review') return json(res, 200, await learn.answerReview(b.answer));
      return json(res, 404, { error: 'Unknown action' });
    }

    // The old Netrun address, from before it became the only page.
    if (url.pathname === '/netrun' || url.pathname.startsWith('/netrun/')) { res.writeHead(301, { location: '/' }); return res.end(); }
    const path = normalize(url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname);
    const file = join(PUBLIC, path);
    if (!file.startsWith(PUBLIC)) return json(res, 403, { error: 'Forbidden' });
    let data = await readFile(file);
    if (file === join(PUBLIC, 'index.html')) {
      data = data.toString().replace('<!--theme-->', `<style id="theme">${themeCss(theme.current)}</style>`);
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT') return json(res, 404, { error: 'Not found' });
    if (typeof err.code === 'number') return json(res, err.code, { error: err.message });
    console.error(err);
    json(res, 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Roundtrip is mapping your network at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  scanner.start();
});

function shutdown() {
  scanner.stopAllScans();
  store.flush();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
