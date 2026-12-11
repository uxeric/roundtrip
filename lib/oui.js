import { readFileSync, existsSync } from 'node:fs';

// MAC vendor lookup from whichever IEEE OUI database the system already has.
const SOURCES = [
  { path: '/usr/share/hwdata/oui.txt', re: /^([0-9A-F]{2})-([0-9A-F]{2})-([0-9A-F]{2})\s+\(hex\)\s+(.+)$/ },
  { path: '/usr/share/ieee-data/oui.txt', re: /^([0-9A-F]{2})-([0-9A-F]{2})-([0-9A-F]{2})\s+\(hex\)\s+(.+)$/ },
  { path: '/usr/share/misc/oui.txt', re: /^([0-9A-F]{2})-([0-9A-F]{2})-([0-9A-F]{2})\s+\(hex\)\s+(.+)$/ },
  { path: '/usr/share/nmap/nmap-mac-prefixes', re: /^([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})\s+(.+)$/ },
];

let table = null;

function load() {
  table = new Map();
  for (const { path, re } of SOURCES) {
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(re);
      if (m) table.set(m[1] + m[2] + m[3], tidy(m[4]));
    }
    if (table.size) break;
  }
}

// "Hui Zhou Gaoshengda Technology Co.,LTD" -> "Hui Zhou Gaoshengda Technology"
function tidy(name) {
  let n = name.trim()
    .replace(/[,.]?\s*(Co\.?,?\s*)?(Ltd|LTD|Limited|Inc|INC|Corp|CORP|Corporation|CORPORATION|GmbH|LLC|BV|B\.V|AB|AG|S\.A|SA|Pty|Corporate)\.?\s*$/i, '')
    .replace(/[,.]?\s*(Co\.?,?\s*)?(Ltd|LTD|Limited|Inc|Corp|Corporation|Corporate)\.?\s*$/i, '')
    .replace(/[,\s]+$/, '');
  if (n === n.toUpperCase() && n.length > 4) {
    n = n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return n;
}

export function vendorOf(mac) {
  if (!mac) return null;
  if (!table) load();
  return table.get(mac.replace(/[:-]/g, '').slice(0, 6).toUpperCase()) ?? null;
}
