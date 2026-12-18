// Adds meaning to raw port entries: who started it, which project it belongs to,
// whether it looks orphaned or stale. The heuristics are documented in docs/HEURISTICS.md.

import path from 'node:path';
import { descendants, isDockerProcess } from './system.js';
import { findProjectRoot, readPackage } from './projects.js';

const DEV_RUNTIMES = new Set([
  'node', 'bun', 'deno', 'python', 'python3', 'ruby', 'php', 'java', 'go', 'dotnet',
  'uvicorn', 'gunicorn', 'flask', 'rails', 'cargo', 'air', 'nodemon', 'esbuild', 'vite',
]);
const STALE_SECONDS = 24 * 3600;
const IS_WIN = process.platform === 'win32';

function baseName(name) {
  return String(name || '').toLowerCase().replace(/\.exe$/, '');
}

function isDevProcess(entry) {
  return DEV_RUNTIMES.has(baseName(entry.name)) || /node_modules/.test(entry.cmd || '');
}

// Absolute paths mentioned in a command line (quoted or not).
function pathsIn(cmd) {
  if (!cmd) return [];
  const re = IS_WIN ? /"([A-Za-z]:\\[^"]+)"|([A-Za-z]:[\\/][^\s"]+)/g : /"(\/[^"]+)"|(?:^|\s)(\/[^\s"]+)/g;
  return [...cmd.matchAll(re)].map((m) => m[1] || m[2]);
}

function samePath(a, b) {
  return IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function insidePath(file, dir) {
  const rel = path.relative(IS_WIN ? dir.toLowerCase() : dir, IS_WIN ? file.toLowerCase() : file);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Project for a process: a registered project whose folder appears in the command line wins;
// otherwise the nearest package.json above a path in the command line (skipping the runtime itself).
function projectFor(entry, projects) {
  const paths = pathsIn(entry.cmd);
  for (const p of projects) if (paths.some((f) => insidePath(f, p.path))) return { id: p.id, name: p.name, path: p.path };
  for (const f of paths) {
    if (/[\\/](nodejs|Program Files|Python\d*|usr[\\/]bin|usr[\\/]local[\\/]bin)[\\/]/i.test(f) && !/node_modules/.test(f)) continue;
    const root = findProjectRoot(f);
    if (root) {
      const known = projects.find((p) => samePath(p.path, root));
      return known ? { id: known.id, name: known.name, path: known.path } : { id: null, name: readPackage(root)?.name || path.basename(root), path: root };
    }
  }
  return null;
}

// Orphan: a dev process whose parent is gone. Windows keeps the dead parent's PID in ppid,
// so the parent must be missing or younger than the child (PID reused). On macOS/Linux an
// orphan is re-parented to PID 1.
function isOrphan(entry, procs) {
  if (!isDevProcess(entry) || entry.ppid == null) return false;
  if (!IS_WIN) return entry.ppid === 1;
  const parent = procs.get(entry.ppid);
  return !parent || (parent.uptime != null && entry.uptime != null && parent.uptime < entry.uptime);
}

function isService(entry, procs) {
  if (!IS_WIN) return false;
  const parent = baseName(procs.get(entry.ppid)?.name);
  return parent === 'services' || parent === 'svchost';
}

// Loopback-only sockets cannot be reached from other machines; anything else (0.0.0.0, ::, a LAN IP) can.
const isLoopback = (a) => /^127\./.test(a) || a === '::1' || /^::ffff:127\./i.test(a);
const isExposed = (p) => p.addresses.some((a) => !isLoopback(a));

// ctx: { procs, runs (running run objects), projects (config entries with name), labels, containers }
function annotate(ports, { procs, runs, projects, labels, containers = [], portSettings = {}, staleSeconds = STALE_SECONDS }) {
  const owners = new Map(); // pid -> run
  for (const run of runs) for (const pid of descendants(run.pid, procs)) owners.set(pid, run);

  return ports.map((p) => {
    const docker = isDockerProcess(p.name);
    const container = docker ? containers.find((c) => c.ports.includes(p.port)) : null;
    // A Compose container belongs to the project in its folder, and to that service's run.
    const composeProject = container?.composeDir ? projects.find((x) => samePath(x.path, container.composeDir)) : null;
    const run = owners.get(p.pid) ?? (composeProject ? runs.find((r) => r.projectId === composeProject.id && r.service === container.service) : undefined);
    const project = run ? projects.find((x) => x.id === run.projectId) : composeProject;
    const orphan = !run && isOrphan(p, procs);
    // Docker first: its port proxy is never stopped as a process, even for a service LocalHub runs.
    const source = docker ? 'docker'
      : run ? 'localhub'
      : p.protected?.startsWith('LocalHub') ? 'self'
      : p.protected ? 'system'
      : orphan ? 'orphan'
      : isService(p, procs) ? 'service'
      : 'external';
    return {
      ...p,
      source,
      run: run ? { projectId: run.projectId, script: run.script } : null,
      project: project ? { id: project.id, name: project.name, path: project.path } : projectFor(p, projects),
      service: container?.service ?? null,
      stale: source !== 'localhub' && isDevProcess(p) && (p.uptime ?? 0) > staleSeconds,
      label: labels[p.port] || null,
      exposed: isExposed(p),
      url: null, // the project's name.localhost address, filled in by the server
      note: portSettings[p.port]?.note ?? null,
      pinned: !!portSettings[p.port]?.pinned,
      healthPath: portSettings[p.port]?.healthPath ?? null,
      userProtected: !!portSettings[p.port]?.protect, // protected by the user in LocalHub's port settings
      container: container ? { id: container.id, name: container.name, image: container.image } : null,
    };
  });
}

export { annotate, isOrphan, isDevProcess, isExposed, pathsIn, projectFor };
