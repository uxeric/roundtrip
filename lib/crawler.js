import * as c from './collect.js';
import { COMMON, TOP1000, SWEEP_CHUNKS, portSpec, rangeLabel, checkedCount, ALL_PORTS } from './portsets.js';
import { describePort } from '../public/ports.js';

// The port crawler works quietly in the background, one device at a time:
//
//   1. common   the ~270 ports most likely to be open, plus web-dev ports
//   2. top1000  the rest of nmap's 1,000 most common ports
//   3. sweep    everything else, 2,048 ports per step
//   4. done     fully explored
//
// Every device gets its common ports checked before any device moves on to
// the long sweep. Once explored, open ports and the common set are rechecked
// hourly, and the whole range is swept again weekly.

const RATE = 100;                     // probes per second, at most
const PAUSE = 2_000;                  // rest between steps
const IDLE = 30_000;                  // nothing to do: look again in a while
const RECHECK = 60 * 60_000;
const RESWEEP = 7 * 24 * 60 * 60_000;
const PHASE_RANK = { common: 0, top1000: 1, sweep: 2 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const age = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);

export class Crawler {
  constructor(scanner, store) {
    this.scanner = scanner;
    this.store = store;
    this.current = null;
    this.wake = null;
  }

  get paused() {
    return !!this.store.settings.crawler?.paused;
  }

  setPaused(paused) {
    this.store.settings.crawler = { ...this.store.settings.crawler, paused: !!paused };
    this.store.save();
    if (paused) this.current?.cancel?.();
    this.wake?.();
    this.scanner.changed();
  }

  start() {
    this.loop().catch((err) => console.error('Port crawler stopped:', err));
  }

  async rest(ms) {
    await new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.wake = () => { clearTimeout(t); resolve(); };
    });
    this.wake = null;
  }

  async loop() {
    await sleep(20_000); // let the first LAN scan and tailnet status land
    for (;;) {
      if (this.paused) { await this.rest(IDLE); continue; }
      const job = this.pick();
      if (!job) { await this.rest(IDLE); continue; }
      try {
        await this.run(job);
      } catch (err) {
        console.error('Port crawler step failed:', err);
      }
      this.current = null;
      this.scanner.changed();
      await this.rest(PAUSE);
    }
  }

  coverageOf(target) {
    return this.store.coverage(target) ?? { phase: 'common', chunk: 0, started_at: null, swept_at: null, checked_at: null, last_work: null };
  }

  // Decide the next step: hourly rechecks first (they're short), then
  // exploration, least-explored phase first, longest-waiting target first.
  pick() {
    const targets = this.scanner.portTargets().filter((t) => !this.scanner.portJobs.has(t.jobKey));
    let explore = null;
    for (const t of targets) {
      const cov = this.coverageOf(t.target);
      if (cov.phase === 'done' && age(cov.swept_at) > RESWEEP) {
        Object.assign(cov, { phase: 'common', chunk: 0, started_at: now() });
        this.store.setCoverage(t.target, cov);
      }
      if (cov.checked_at && age(cov.checked_at) > RECHECK && (cov.phase === 'done' || cov.phase === 'sweep' || cov.phase === 'top1000')) {
        return { t, cov, kind: 'recheck' };
      }
      if (cov.phase !== 'done') {
        const rank = PHASE_RANK[cov.phase];
        if (!explore || rank < explore.rank || (rank === explore.rank && age(cov.last_work) > age(explore.cov.last_work))) {
          explore = { t, cov, kind: cov.phase, rank };
        }
      }
    }
    return explore;
  }

  portsFor(job) {
    if (job.kind === 'recheck') {
      const open = this.store.openPorts(job.t.target).map((p) => p.port);
      return [...new Set([...COMMON, ...open])].sort((a, b) => a - b);
    }
    if (job.kind === 'common') return COMMON;
    if (job.kind === 'top1000') return TOP1000;
    return SWEEP_CHUNKS[job.cov.chunk] ?? [];
  }

  async run(job) {
    const { t, cov } = job;
    const ports = this.portsFor(job);
    if (!ports.length) { this.advance(job); return; }

    this.current = {
      target: t.target, label: t.label, kind: job.kind,
      range: job.kind === 'sweep' ? rangeLabel(ports) : null,
      progress: 0, cancel: null,
    };
    this.scanner.changed();

    let lastEmit = 0;
    const scan = c.portScan(t.ip, {
      ports: portSpec(ports), maxRate: RATE,
      onProgress: (p) => {
        if (!this.current) return;
        this.current.progress = p.percent;
        if (Date.now() - lastEmit > 3000) { lastEmit = Date.now(); this.scanner.changed(); }
      },
    });
    this.current.cancel = scan.cancel;
    const r = await scan.done;
    if (!r.ports) return; // cancelled or failed: try this step again later

    const at = now();
    const { opened, closed } = this.store.recordPortScan(t.target, ports, r.ports, at);

    // Ask newly opened ports (and any we never identified) what they are.
    const unknown = this.store.openPorts(t.target).filter((p) => !p.service || opened.some((o) => o.port === p.port));
    if (unknown.length) {
      this.current.identifying = true;
      this.scanner.changed();
      const id = await c.portScan(t.ip, { ports: portSpec(unknown.map((p) => p.port)), maxRate: RATE, services: true }).done;
      if (id.ports) this.store.setServices(t.target, id.ports.filter((p) => p.service));
    }

    this.announce(job, t, opened, closed);
    this.advance(job, at);
  }

  // During a first exploration, every open port is "new", so only summarise.
  // Afterwards (rechecks, weekly sweeps) each change is worth a line.
  announce(job, t, opened, closed) {
    const subject = t.subject;
    const known = this.store.openPorts(t.target);
    const name = (p) => {
      const row = known.find((k) => k.port === p.port) ?? p;
      return describePort(row).what;
    };
    const exploringFirstTime = job.kind !== 'recheck' && !job.cov.swept_at;
    if (!exploringFirstTime) {
      for (const p of opened) this.store.log('port-open', subject, `Port ${p.port} opened on ${t.label}: ${name(p)}`);
    }
    for (const p of closed) this.store.log('port-closed', subject, `Port ${p.port} closed on ${t.label} (${describePort(p).what})`);
    if (exploringFirstTime && job.kind === 'common' && known.length) {
      this.store.log('ports', subject, `${t.label} has ${known.length} open common port${known.length === 1 ? '' : 's'}`);
    }
  }

  advance(job, at = now()) {
    const cov = { ...job.cov, last_work: at };
    if (job.kind === 'recheck') {
      cov.checked_at = at;
    } else if (job.kind === 'common') {
      Object.assign(cov, { phase: 'top1000', checked_at: at, started_at: cov.started_at ?? at });
    } else if (job.kind === 'top1000') {
      Object.assign(cov, { phase: 'sweep', chunk: 0 });
    } else if (job.kind === 'sweep') {
      cov.chunk += 1;
      if (cov.chunk >= SWEEP_CHUNKS.length) {
        const firstTime = !cov.swept_at;
        Object.assign(cov, { phase: 'done', chunk: 0, swept_at: at });
        if (firstTime) {
          const n = this.store.openPorts(job.t.target).length;
          this.store.log('ports', job.t.subject, `Finished exploring all ${ALL_PORTS.toLocaleString('en-US')} ports on ${job.t.label}: ${n} open`);
        }
      }
    }
    this.store.setCoverage(job.t.target, cov);
  }

  // What the UI shows for one target.
  infoFor(target) {
    const cov = this.store.coverage(target);
    return {
      phase: cov?.phase ?? 'common',
      checked: checkedCount(cov),
      total: ALL_PORTS,
      sweptAt: cov?.swept_at ?? null,
      checkedAt: cov?.checked_at ?? null,
      active: this.current?.target === target ? this.publicCurrent() : null,
    };
  }

  publicCurrent() {
    if (!this.current) return null;
    const { target, label, kind, range, progress, identifying } = this.current;
    return { target, label, kind, range, progress, identifying: !!identifying };
  }

  status() {
    const targets = this.scanner.portTargets();
    const explored = targets.filter((t) => this.store.coverage(t.target)?.phase === 'done').length;
    return { paused: this.paused, current: this.publicCurrent(), targets: targets.length, explored };
  }
}
