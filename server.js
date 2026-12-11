#!/usr/bin/env node
// Roundtrip: a map of your local network and tailnet, placed by round-trip time.
// Run with `node server.js`, then open http://localhost:4280

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './lib/store.js';
import { Scanner } from './lib/scanner.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 4280);
const HOST = process.env.HOST ?? '127.0.0.1';

const store = new Store(join(ROOT, 'data'));
const scanner = new Scanner(store);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

const clients = new Set();
scanner.on('change', (snap) => {
  const msg = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`;
  for (const res of clients) res.write(msg);
});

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
      return json(res, 404, { error: 'Unknown action' });
    }

    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = join(PUBLIC, path);
    if (!file.startsWith(PUBLIC)) return json(res, 403, { error: 'Forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT') return json(res, 404, { error: 'Not found' });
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
