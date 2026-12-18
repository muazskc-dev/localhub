// CPU and memory of each project's processes over the last 10 minutes, from the process list the
// ports view already reads. CPU % is for the whole computer (all cores = 100), like the CPU meter.
import os from 'node:os';
import { descendants } from './system.js';

const KEEP_MS = 10 * 60_000;
const MIN_GAP_MS = 1500; // the panel and the terminal UI may both ask; one sample is enough

export function createUsage({ cores = os.cpus().length, now = Date.now } = {}) {
  /** @type {Map<number, { cpu: number, t: number }>} */
  let before = new Map();
  /** @type {Map<string, { t: number, cpu: number, mem: number }[]>} */
  const history = new Map();
  const latest = new Map();
  /** @type {{ t: number, cpu: number, mem: number }[]} */
  const dev = [];
  let last = 0;

  const keep = (list, item) => {
    list.push(item);
    while (list.length && item.t - list[0].t > KEEP_MS) list.shift();
  };

  /**
   * @param {Map<number, any>} procs the process list (pid -> { ppid, uptime, cpu (seconds), memory })
   * @param {Map<string, number[]>} groups project id -> the pids its processes start from
   */
  function sample(procs, groups) {
    const t = now();
    if (t - last < MIN_GAP_MS) return;
    const elapsed = last ? (t - last) / 1000 : 0;
    last = t;
    const percent = (pid) => {
      const p = procs.get(pid);
      const b = before.get(pid);
      // A smaller CPU time than before: the pid was reused by a new process.
      return p?.cpu != null && b && elapsed > 0 && p.cpu >= b.cpu ? ((p.cpu - b.cpu) / elapsed) * 100 / cores : 0;
    };
    let devCpu = 0;
    let devMem = 0;
    latest.clear();
    for (const [id, roots] of groups) {
      const pids = new Set(roots.flatMap((pid) => descendants(pid, procs)));
      let cpu = 0;
      let mem = 0;
      for (const pid of pids) {
        cpu += percent(pid);
        mem += procs.get(pid)?.memory ?? 0;
      }
      cpu = Math.round(cpu * 10) / 10;
      latest.set(id, { cpu, mem });
      if (!history.has(id)) history.set(id, []);
      keep(history.get(id), { t, cpu, mem });
      devCpu += cpu;
      devMem += mem;
    }
    before = new Map([...procs.values()].filter((p) => p.cpu != null).map((p) => [p.pid, { cpu: p.cpu, t }]));
    keep(dev, { t, cpu: Math.round(devCpu * 10) / 10, mem: devMem });
    for (const [id, list] of history) if (!list.length || t - list.at(-1).t > KEEP_MS) history.delete(id);
  }

  return {
    sample,
    of: (id) => ({ ...(latest.get(id) ?? { cpu: 0, mem: 0 }), running: latest.has(id), history: history.get(id) ?? [] }),
    dev: () => dev,
  };
}
