import { readFileSync, existsSync } from 'node:fs';

// Ports web developers commonly leave listening: dev servers, debuggers,
// local databases, mail catchers, dashboards.
export const DEV_PORTS = [
  1025, 1234, 1313, 1433, 2368, 2375, 2376, 2379, 3000, 3001, 3002, 3003, 3005, 3030, 3100, 3306, 3333,
  4000, 4001, 4040, 4173, 4200, 4321, 4443, 4444, 4566, 4567, 5000, 5001, 5005, 5050, 5173, 5174, 5175,
  5432, 5500, 5555, 5601, 6006, 6379, 6443, 7000, 7070, 7474, 7860, 8000, 8001, 8008, 8025, 8042, 8069,
  8080, 8081, 8082, 8083, 8085, 8086, 8088, 8090, 8095, 8100, 8180, 8384, 8443, 8500, 8501, 8545, 8761,
  8787, 8888, 8983, 9000, 9001, 9090, 9092, 9093, 9200, 9229, 9230, 9292, 9411, 9443, 9876, 10000,
  11434, 15672, 16686, 19000, 19006, 24678, 27017, 35729,
];

const FALLBACK_TOP = [
  21, 22, 23, 25, 53, 80, 110, 111, 135, 139, 143, 161, 389, 443, 445, 515, 548, 554, 587, 631, 993,
  995, 1723, 1900, 2049, 3389, 5353, 5900, 8008, 8009, 9100, 49152, 62078,
];

// TCP ports ranked by how often nmap's survey found them open.
function rankedTcp() {
  const path = '/usr/share/nmap/nmap-services';
  if (!existsSync(path)) return FALLBACK_TOP;
  const rows = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\S+\s+(\d+)\/tcp\s+([\d.]+)/);
    if (m) rows.push([Number(m[1]), Number(m[2])]);
  }
  return rows.sort((a, b) => b[1] - a[1]).map((r) => r[0]);
}

const ranked = rankedTcp();
const uniqSorted = (xs) => [...new Set(xs)].sort((a, b) => a - b);

export const COMMON = uniqSorted([...ranked.slice(0, 200), ...DEV_PORTS]);
const commonSet = new Set(COMMON);
export const TOP1000 = uniqSorted(ranked.slice(0, 1000).filter((p) => !commonSet.has(p)));
const earlySet = new Set([...COMMON, ...TOP1000]);

export const CHUNK = 2048;
const rest = [];
for (let p = 1; p <= 65535; p++) if (!earlySet.has(p)) rest.push(p);
export const SWEEP_CHUNKS = [];
for (let i = 0; i < rest.length; i += CHUNK) SWEEP_CHUNKS.push(rest.slice(i, i + CHUNK));

export const ALL_PORTS = 65535;

// How many ports a target has had checked, given where it is in exploring.
export function checkedCount(cov) {
  if (!cov) return 0;
  if (cov.phase === 'done') return ALL_PORTS;
  let n = 0;
  if (cov.phase === 'top1000' || cov.phase === 'sweep') n += COMMON.length;
  if (cov.phase === 'sweep') {
    n += TOP1000.length;
    for (let i = 0; i < Math.min(cov.chunk, SWEEP_CHUNKS.length); i++) n += SWEEP_CHUNKS[i].length;
  }
  return n;
}

// [1,2,3,7,9,10] -> "1-3,7,9-10" for nmap's -p
export function portSpec(ports) {
  const out = [];
  let start = null, prev = null;
  for (const p of ports) {
    if (start === null) { start = prev = p; continue; }
    if (p === prev + 1) { prev = p; continue; }
    out.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = prev = p;
  }
  if (start !== null) out.push(start === prev ? `${start}` : `${start}-${prev}`);
  return out.join(',');
}

export function rangeLabel(ports) {
  if (!ports.length) return '';
  const fmt = (n) => n.toLocaleString('en-US');
  return `${fmt(ports[0])}–${fmt(ports[ports.length - 1])}`;
}
