import { execFile } from 'node:child_process';

// Run a command and always resolve. A timeout or non-zero exit still returns
// whatever stdout was captured, because tools like `avahi-browse` are killed
// on purpose once they've dumped their cache.
export function run(cmd, args, { timeout = 20_000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 32 << 20 }, (err, stdout = '', stderr = '') => {
      resolve({ ok: !err, stdout, stderr, missing: err?.code === 'ENOENT' });
    });
  });
}

export async function runJSON(cmd, args, opts) {
  const r = await run(cmd, args, opts);
  if (!r.stdout.trim()) return null;
  try {
    // `tailscale netcheck --format=json` prefixes a warning comment line.
    const start = r.stdout.search(/[[{]/);
    return JSON.parse(r.stdout.slice(start));
  } catch {
    return null;
  }
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
