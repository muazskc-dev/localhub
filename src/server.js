// HTTP server for the panel. Security model (localhost-only tool that can run and stop processes):
// - binds 127.0.0.1 only
// - rejects any Host header other than 127.0.0.1:<port> / localhost:<port> (DNS rebinding)
// - state-changing requests need a same-origin Origin header and the per-run token that is
//   embedded in index.html (other sites cannot read it); no CORS headers are ever sent
// - the event stream needs the token as a query parameter (EventSource cannot send headers)
// - script logs may hold secrets, so reading them needs the token too

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as system from './system.js';
import * as projects from './projects.js';
import * as config from './config.js';
import { annotate } from './insights.js';
import { healthCheck, scanNetwork, localNetworks, isPrivate } from './net.js';
import { Runner } from './runner.js';
import { assignHosts, validHost, routeTable, urlFor } from './names.js';
import { createGateway, hostName, listenLoopback } from './gateway.js';
import { isTrusted, loadCa, tlsOptions } from './certs.js';
import { qrSvg } from './qr.js';
import { Failures } from './failures.js';
import { checksAllowed, createUpdater, localChangelog } from './updates.js';
import { createUsage } from './usage.js';
import { InstallError, assetName, installCloudflared, localCloudflared, removeCloudflared } from './cloudflared.js';
import { DOMAIN_PORT, ShareError, ShareManager, findCloudflared, forgetToken, hasToken, installHint, newPassword, saveToken, validHostname } from './share.js';
import { isAutostart, setAutostart } from './autostart.js';
import { DEFAULTS, SettingsError, applyPatch, argsFor, envFiles, envFor, globalSettings, portSettings, projectSettings } from './settings.js';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/theme.js': ['theme.js', 'text/javascript; charset=utf-8'],
  '/fonts/Geist-Variable.woff2': ['fonts/Geist-Variable.woff2', 'font/woff2'],
  '/fonts/GeistMono-Variable.woff2': ['fonts/GeistMono-Variable.woff2', 'font/woff2'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
};
const LOCALES = ['en', 'tr', 'zh-CN', 'ja', 'es', 'fr', 'ru', 'pt-BR'];
for (const l of LOCALES) STATIC[`/locales/${l}.json`] = [`locales/${l}.json`, 'application/json; charset=utf-8'];
const MODULES = ['core', 'sidebar', 'overview', 'projects', 'ports', 'network', 'shares', 'updates', 'settings', 'dock', 'palette'];
for (const m of MODULES) STATIC[`/js/${m}.js`] = [`js/${m}.js`, 'text/javascript; charset=utf-8'];
// Read once at start: an update installed in the background replaces these files on disk, and
// this LocalHub must keep serving the panel of its own version until it restarts.
const FILES = new Map(Object.values(STATIC).map(([file]) => [file, fs.readFileSync(path.join(PUBLIC, file))]));
const MAX_ACTIVITY = 100;
const MAX_BODY = 16 * 1024;
const MAX_SSE_BUFFER = 1 << 20;

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type']).startsWith('application/json')) {
      return reject(new HttpError(415, 'Content-Type must be application/json'));
    }
    let size = 0;
    const chunks = [];
    // Past the limit the rest is read and dropped, so the 413 answer still reaches the client
    // (destroying the request would cut the connection before it is sent).
    req.on('data', (c) => {
      if (size > MAX_BODY) return;
      size += c.length;
      if (size > MAX_BODY) {
        chunks.length = 0;
        reject(new HttpError(413, 'Request body too large'));
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return;
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        resolve(body);
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function toInt(value, min, max, name) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${name}`);
  return n;
}

const toPort = (v) => toInt(v, 1, 65535, 'port');

// gateway: also serve name.localhost on port 80 when it is free (the panel port always does).
// openUrl and restartBaseMs are there for the tests.
// autoStart: start the projects set to start with LocalHub (the panel and terminal UI do; lochub run and mcp do not).
// updates: true checks npm for new versions (the panel and terminal UI; off in CI); tests pass the
// updater's options instead. onRestart(resume): the owner starts the new version after an update.
function createServer({ port, version, gateway: publicPorts = false, autoStart = false, openUrl = system.openUrl, restartBaseMs = 1000, updates = false, onRestart = null }) {
  const token = crypto.randomBytes(32).toString('hex');
  // localhub.localhost is the panel too (on port 80 it has no port in the Host header).
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `localhub.localhost:${port}`, 'localhub.localhost']);
  const origins = new Set([...hosts].flatMap((h) => [`http://${h}`, `https://${h}`]));
  const state = config.load();
  if (assignHosts(state.projects)) config.save(state);
  state.portSettings ??= {};
  // startAtLogin is whatever the system has: the entry may have been removed by hand.
  const settingsOf = () => ({ ...DEFAULTS, ...state.settings, startAtLogin: isAutostart() });
  const usage = createUsage();
  // The computer's CPU and memory every 5 s, for the 10-minute charts.
  /** @type {{ t: number, cpu: number | null, mem: number }[]} */
  const machine = [];
  let machineCpu = cpuTimes();
  function sampleMachine() {
    const now = cpuTimes();
    const total = now.total - machineCpu.total;
    const idle = now.idle - machineCpu.idle;
    machineCpu = now;
    machine.push({ t: Date.now(), cpu: total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null, mem: os.totalmem() - os.freemem() });
    while (machine.length && Date.now() - machine[0].t > 10 * 60_000) machine.shift();
  }
  const updater = (updates === true ? checksAllowed() : !!updates)
    ? createUpdater({ version, ...(typeof updates === 'object' && updates ? updates : {}), onChange: (st) => broadcast('update', st), onLine: (line) => broadcast('update-line', { line }) })
    : null;
  // Checks npm; with automatic updates on, installs a newer version in the background. The new
  // version runs from the next start (or a restart the user asks for), so nothing running stops.
  async function checkForUpdate() {
    const st = await updater.check();
    if (st.available && st.command && !st.installing && settingsOf().autoUpdate) {
      await updater.installLatest().then((v) => record('update-installed', { version: v }), () => {});
    }
    return updater.status();
  }
  const runner = new Runner();
  runner.maxLines = settingsOf().logLines;
  const clients = new Set();
  const activity = []; // recent events for the Overview page, oldest first
  let lastCpu = cpuTimes();

  const save = () => config.save(state);
  const tokenOk = (given) => {
    const a = Buffer.from(String(given || ''));
    const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  function checkWrite(req) {
    if (!origins.has(req.headers.origin)) throw new HttpError(403, 'Cross-origin request rejected');
    if (!tokenOk(req.headers['x-localhub-token'])) throw new HttpError(403, 'Missing or invalid token');
  }

  let installing = null; // one cloudflared download at a time
  function broadcast(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      // A client that stopped reading would buffer output without limit: drop it, EventSource reconnects.
      if (res.writableLength > MAX_SSE_BUFFER) {
        clients.delete(res);
        res.destroy();
      } else res.write(msg);
    }
  }
  const failures = new Failures();

  // Shares reach only dev servers: never LocalHub, system processes or ports the user protected.
  const unshareable = (e) => !!(e.protected || e.userProtected || ['system', 'service', 'self'].includes(e.source));
  async function resolveShare(target, fresh = false) {
    await nameRoutes(fresh);
    if (target.projectId) {
      const r = [...routeCache.table.values()].find((x) => x.projectId === target.projectId && x.port);
      const e = r && routeCache.ports.find((x) => x.port === r.port);
      return r && !(e && unshareable(e)) ? { port: r.port, address: r.address, name: r.name } : null;
    }
    const e = routeCache.ports.find((x) => x.port === target.port);
    if (!e || unshareable(e)) return null;
    return { port: e.port, address: e.addresses.some((a) => a === '127.0.0.1' || a === '0.0.0.0' || a === '::') ? '127.0.0.1' : '::1', name: e.project?.name || e.name };
  }
  const shares = new ShareManager({ resolve: (t) => resolveShare(t), onChange: () => broadcast('shares', { shares: shares.list() }) });
  runner.on('log', (line) => broadcast('log', line));
  runner.on('run', (run) => {
    broadcast('run', run);
    const project = state.projects.find((p) => p.id === run.projectId);
    record('run', { project: project?.name || null, projectId: run.projectId, script: run.script, status: run.status, exitCode: run.exitCode, stopped: !!run.stopped });
    if (project && run.status !== 'running') {
      const command = infoOf(project).scripts[run.script] ?? run.script;
      const failure = failures.add(run, { name: project.name, path: project.path }, command, runner.lines(run.projectId, run.script));
      if (failure) broadcast('failure', { ...failure, notify: project.notify !== false });
      if (failure && project.restartOnCrash) scheduleRestart(project, run.script);
    }
  });

  // Restart on crash: wait 1, 2, 4, 8, 16 s; give up after 5 tries in 10 minutes. A user Stop cancels it.
  const restarts = new Map();
  function scheduleRestart(p, script) {
    const key = runner.key(p.id, script);
    const entry = restarts.get(key) ?? { times: [], timer: null };
    entry.times = entry.times.filter((t) => Date.now() - t < 10 * 60_000);
    if (entry.times.length >= 5) {
      restarts.delete(key);
      record('restart-gave-up', { project: p.name, projectId: p.id, script });
      return;
    }
    const delay = restartBaseMs * 2 ** entry.times.length;
    entry.times.push(Date.now());
    record('restart', { project: p.name, projectId: p.id, script, attempt: entry.times.length, seconds: delay / 1000 });
    entry.timer = setTimeout(() => {
      entry.timer = null;
      startScript(p, script).catch((err) => record('restart-failed', { project: p.name, projectId: p.id, script, error: err.message }));
    }, delay);
    entry.timer.unref?.();
    restarts.set(key, entry);
  }
  // Returns whether a restart was waiting.
  function cancelRestart(id, script) {
    const entry = restarts.get(runner.key(id, script));
    restarts.delete(runner.key(id, script));
    if (!entry?.timer) return false;
    clearTimeout(entry.timer);
    return true;
  }

  // Settings come from the panel: SettingsError means bad input (400).
  const validated = (fn, input) => {
    try {
      return fn(input);
    } catch (err) {
      throw err instanceof SettingsError ? new HttpError(400, err.message) : err;
    }
  };

  function record(type, data) {
    const event = { t: Date.now(), type, ...data };
    activity.push(event);
    if (activity.length > MAX_ACTIVITY) activity.shift();
    broadcast('activity', event);
  }

  // CPU use since the previous call (the panel polls this), memory, and the disk holding the home folder.
  function systemView() {
    // The 5-second sample, so several open panels see the same figure; a fresh reading only
    // until the first sample exists.
    const latest = machine.at(-1);
    let cpu = latest?.cpu != null && Date.now() - latest.t < 10_000 ? Math.round(latest.cpu) : null;
    if (cpu == null) {
      const now = cpuTimes();
      const total = now.total - lastCpu.total;
      cpu = total > 0 ? Math.round((1 - (now.idle - lastCpu.idle) / total) * 100) : null;
      lastCpu = now;
    }
    let disk = null;
    try {
      const s = fs.statfsSync(os.homedir());
      disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
    } catch { /* not supported here */ }
    return {
      cpu, cores: os.cpus().length, memory: { total: os.totalmem(), free: os.freemem() }, disk,
      hostname: os.hostname(), platform: process.platform, arch: process.arch, node: process.version,
      version, pid: process.pid, configDir: config.configDir(),
      history: machine, dev: usage.dev(),
      // For the Overview's configuration card: are named addresses on ports 80/443, and is HTTPS trusted.
      addresses: { http: gatewayPorts.http, https: gatewayPorts.https, tls: gatewayPorts.tls, panelPort: port },
    };
  }

  function getProject(id) {
    const p = state.projects.find((x) => x.id === id);
    if (!p) throw new HttpError(404, 'Project not found');
    return p;
  }

  const addressOf = (host) => urlFor(host, { ...gatewayPorts, panelPort: port });

  // What a project's files give, plus the user's own commands from its settings.
  const infoOf = (p) => projects.withCommands(projects.inspect(p.path), p.commands);

  // The tasks "Start together" runs, in order: the project's own list, else its Compose services
  // (dependencies first) and then its main task.
  function startList(p, info = infoOf(p)) {
    const list = p.startTogether?.length ? p.startTogether : [...info.services, ...(info.main && !info.services.includes(info.main) ? [info.main] : [])];
    return list.filter((s) => Object.hasOwn(info.tasks, s));
  }

  // Starts the list one by one. A step is ready once LocalHub sees its port, its output prints an
  // address, it ends with exit code 0 (a migration), or it still runs after 10 s (a worker with
  // no port); it fails when it exits with an error or cannot start. Already running steps are kept.
  async function startTogether(p) {
    const steps = [];
    for (const script of startList(p)) {
      const current = runner.forProject(p.id).find((r) => r.script === script && r.status === 'running');
      if (current) {
        steps.push({ script, state: 'running' });
        continue;
      }
      let run;
      try {
        run = await startScript(p, script);
      } catch (err) {
        return { steps, failed: { script, reason: err.message } };
      }
      const reason = await waitReady(p, run);
      if (reason) return { steps, failed: { script, reason } };
      steps.push({ script, state: 'started' });
    }
    return { steps, failed: null };
  }

  async function waitReady(p, run, seconds = 10) {
    for (let i = 0; i < seconds; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const now = runner.forProject(p.id).find((r) => r.id === run.id);
      if (!now) return 'it was removed';
      if (now.status !== 'running') return now.exitCode === 0 ? null : `it exited with code ${now.exitCode ?? 'unknown'}`;
      if (now.logPort) return null;
      const ports = await portsView().catch(() => []);
      if (ports.some((x) => x.run?.projectId === p.id && x.run.script === run.script)) return null;
    }
    return null;
  }

  function projectView(p) {
    const info = infoOf(p);
    return {
      ...p, ...info, id: p.id, path: p.path, name: p.displayName || info.name, packageName: info.name,
      pm: p.pm || info.pm, pmOverride: p.pm ?? null, pmDetected: info.pm, envFiles: envFiles(p.path), url: addressOf(p.host), runs: runner.forProject(p.id),
      usage: usage.of(p.id), startList: startList(p, info),
    };
  }

  // Starts a script with the project's settings (port, arguments, environment). If the port it
  // uses is held by a process LocalHub did not start, answers 409 with the owner; force stops
  // that owner first, unless the user protected the port.
  async function startScript(p, script, { force = false } = {}) {
    const info = infoOf(p);
    const task = script === 'install' ? info.install : Object.hasOwn(info.tasks, script) ? info.tasks[script] : null;
    if (!task) throw new HttpError(400, script === 'install' ? 'Nothing to install for this project' : 'Unknown script');
    const port = p.port ?? p.lastPort;
    // Docker reports its own port conflicts for Compose services.
    if (script !== 'install' && task.kind !== 'compose' && port) {
      const owner = (await portsView()).find((x) => x.port === port && x.source !== 'localhub');
      if (owner && !force) throw new HttpError(409, `Port ${port} is in use by ${owner.name || 'another process'} (PID ${owner.pid})`, { conflict: owner });
      if (owner) {
        if (owner.protected) throw new HttpError(403, `Refusing to stop PID ${owner.pid}: ${owner.protected}`);
        if (owner.userProtected) throw new HttpError(403, `Port ${port} is protected in LocalHub; stop ${owner.name || 'it'} yourself first`);
        await system.killTree(owner.pid);
        record('kill', { port: owner.port, pid: owner.pid, name: owner.name });
      }
    }
    const env = validated(envFor, p);
    const args = script === 'install' ? [] : validated(() => argsFor(p, script, info.scripts[script]));
    let run;
    try {
      run = runner.start(p, script, task, { pm: p.pm || info.pm || 'npm', args, env });
    } catch (err) {
      throw new HttpError(409, err.message);
    }
    if (p.openOnReady && script !== 'install') openWhenReady(p, run.id);
    return run;
  }

  // Opens the project's address once its dev server listens (checks every second for a minute).
  async function openWhenReady(p, runId) {
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!runner.forProject(p.id).some((r) => r.id === runId && r.status === 'running')) return;
      const mine = (await portsView().catch(() => [])).find((x) => x.run?.projectId === p.id && x.url);
      if (mine) return void openUrl(mine.url);
    }
  }

  // One OS snapshot -> annotated ports; also records the port each running project uses.
  async function portsView() {
    const snap = await system.snapshot();
    const named = state.projects.map((p) => ({ ...p, name: p.name || projects.inspect(p.path).name }));
    const raw = await system.listPorts(snap);
    // Ask Docker only when one of its processes holds a port: `docker ps` is slow without Docker.
    const containers = raw.some((p) => system.isDockerProcess(p.name)) ? await system.readContainers() : [];
    const ports = annotate(raw, { procs: snap.procs, runs: runner.running(), projects: named, labels: state.labels, containers, portSettings: state.portSettings, staleSeconds: settingsOf().staleHours * 3600 });
    // CPU and memory of every project's processes (its scripts and the dev servers it owns).
    const groups = new Map();
    const add = (id, pid) => { if (id && pid) groups.set(id, [...(groups.get(id) || []), pid]); };
    for (const r of runner.running()) add(r.projectId, r.pid);
    for (const p of ports) if (['localhub', 'external', 'orphan'].includes(p.source)) add(p.run?.projectId ?? p.project?.id, p.pid);
    usage.sample(snap.procs, groups);
    const hostOf = new Map(state.projects.map((p) => [p.id, p.host]));
    for (const p of ports) {
      const id = p.run?.projectId ?? p.project?.id;
      if (hostOf.has(id) && ['localhub', 'external', 'orphan'].includes(p.source)) p.url = addressOf(hostOf.get(id));
    }
    // A project's main port: the one its output printed as a URL, else the lowest it listens on.
    const byProject = new Map();
    for (const p of ports) {
      if (p.source === 'localhub') byProject.set(p.run.projectId, [...(byProject.get(p.run.projectId) || []), p.port]);
    }
    let changed = false;
    for (const [id, list] of byProject) {
      const printed = runner.running().find((r) => r.projectId === id && list.includes(r.logPort))?.logPort;
      const main = printed ?? Math.min(...list);
      const proj = state.projects.find((x) => x.id === id);
      if (proj && proj.lastPort !== main) {
        proj.lastPort = main;
        changed = true;
      }
    }
    if (changed) save();
    return ports;
  }

  function addProject(input) {
    const dir = projects.normalizePath(input);
    if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new HttpError(400, 'Folder not found');
    // Any folder the user picks: one without a known project file runs the commands they add to it.
    const existing = state.projects.find((p) => projects.samePath(p.path, dir));
    if (existing) return existing;
    const project = { id: crypto.randomUUID(), path: dir, name: projects.inspect(dir).name, lastPort: null };
    state.projects.push(project);
    assignHosts(state.projects);
    save();
    record('project-add', { project: project.name });
    return project;
  }

  const routes = {
    'GET /api/health': () => ({ ok: true, app: 'localhub', version }),

    'GET /api/projects': () => ({ projects: state.projects.map(projectView) }),
    'POST /api/projects': async (req) => {
      const body = await readJson(req);
      const paths = Array.isArray(body.paths) ? body.paths : [body.path];
      if (paths.length > 300) throw new HttpError(400, 'Too many folders');
      const added = paths.map(addProject);
      // A dev server of the project may already be running from a terminal: take its port as the
      // project's port, so starting the project from LocalHub finds the conflict.
      if (added.some((p) => p.lastPort == null)) {
        const ports = await portsView().catch(() => []);
        for (const p of added) {
          const own = ports.filter((x) => x.project?.id === p.id && (x.source === 'external' || x.source === 'orphan')).map((x) => x.port);
          if (p.lastPort == null && own.length) p.lastPort = Math.min(...own);
        }
        save();
      }
      return { projects: added.map(projectView) };
    },
    // Projects to suggest: those of dev servers already running from a terminal, then the ones
    // in the usual code folders. Registered and hidden folders are left out.
    'GET /api/discover': async () => {
      const known = [...state.projects.map((p) => p.path), ...(state.hidden || [])];
      const isKnown = (dir) => known.some((k) => projects.samePath(k, dir));
      const running = [];
      for (const p of await portsView()) {
        const proj = p.project;
        if (!proj || proj.id || (p.source !== 'external' && p.source !== 'orphan')) continue;
        if (isKnown(proj.path) || running.some((r) => projects.samePath(r.path, proj.path))) continue;
        running.push({ path: proj.path, name: proj.name, port: p.port });
      }
      const folders = projects.discover({ exclude: [...known, ...running.map((r) => r.path)] }).map((f) => ({ ...f, port: null }));
      return { suggestions: [...running, ...folders] };
    },
    'POST /api/discover/hide': async (req) => {
      const { paths } = await readJson(req);
      if (!Array.isArray(paths) || paths.length > 300 || !paths.every((p) => typeof p === 'string')) throw new HttpError(400, 'paths must be a list of folders');
      state.hidden = [...new Set([...(state.hidden || []), ...paths.map(projects.normalizePath)])].slice(-1000);
      save();
      return { ok: true };
    },
    'POST /api/projects/remove': async (req) => {
      const { id } = await readJson(req);
      const p = getProject(id);
      if (runner.forProject(id).some((r) => r.status === 'running')) throw new HttpError(409, 'Stop its scripts first');
      state.projects = state.projects.filter((x) => x !== p);
      state.hidden = [...(state.hidden || []), p.path].slice(-1000); // removed on purpose: do not suggest it again
      runner.remove(id);
      save();
      record('project-remove', { project: p.name || projects.inspect(p.path).name });
      return { ok: true };
    },
    // Renames a project's address (name.localhost).
    'POST /api/projects/host': async (req) => {
      const { id, host } = await readJson(req);
      const p = getProject(id);
      if (!validHost(host)) throw new HttpError(400, 'Use lowercase letters, digits and dashes (not "localhub")');
      if (state.projects.some((x) => x !== p && x.host === host)) throw new HttpError(409, `${host}.localhost is already taken`);
      p.host = host;
      save();
      return { project: projectView(p) };
    },
    'POST /api/projects/favorite': async (req) => {
      const { id, favorite } = await readJson(req);
      const p = getProject(id);
      if (favorite) p.favorite = true;
      else delete p.favorite;
      save();
      return { ok: true };
    },
    // Opens a registered project's folder in the system file manager.
    'POST /api/open': async (req) => {
      const { id } = await readJson(req);
      system.openPath(getProject(id).path);
      return { ok: true };
    },
    'POST /api/projects/scan': async (req) => {
      const root = projects.normalizePath((await readJson(req)).root);
      if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new HttpError(400, 'Folder not found');
      return {
        root,
        found: projects.scanRoot(root).map((dir) => ({
          path: dir,
          name: projects.inspect(dir).name,
          added: state.projects.some((p) => projects.samePath(p.path, dir)),
        })),
      };
    },

    // Starts a script. If the project's last known port is held by a process LocalHub did not
    // start, answers 409 with the owner; repeat with force:true to stop that owner first.
    // wait: true answers once the script is ready (see waitReady), with its address, or says why not.
    'POST /api/run': async (req) => {
      const { id, script, force, wait } = await readJson(req);
      const p = getProject(id);
      const run = await startScript(p, script, { force: force === true });
      if (wait !== true) return { run };
      const reason = await waitReady(p, run, 30);
      const now = runner.forProject(p.id).find((r) => r.id === run.id) ?? run;
      const own = (await portsView().catch(() => [])).filter((x) => x.run?.projectId === p.id && x.run.script === script);
      const port = now.logPort ?? own.map((x) => x.port).sort((a, b) => a - b)[0] ?? null;
      const url = own.find((x) => x.port === port)?.url ?? (port ? `http://localhost:${port}/` : null);
      return { run: now, ready: !reason, reason, port, url };
    },
    'POST /api/projects/start-together': async (req) => {
      const p = getProject((await readJson(req)).id);
      const result = await startTogether(p);
      record('start-together', { project: p.name, projectId: p.id, failed: result.failed?.script ?? null });
      return result;
    },
    // Stops the project's running tasks: others first, then the "Start together" ones in reverse.
    'POST /api/projects/stop-all': async (req) => {
      const p = getProject((await readJson(req)).id);
      const order = startList(p).reverse();
      const running = runner.forProject(p.id).filter((r) => r.status === 'running').sort((a, b) => order.indexOf(a.script) - order.indexOf(b.script));
      for (const r of running) {
        cancelRestart(p.id, r.script);
        await runner.stop(p.id, r.script).catch(() => {});
      }
      return { stopped: running.map((r) => r.script) };
    },
    'POST /api/stop': async (req) => {
      const { id, script } = await readJson(req);
      getProject(id);
      const waiting = cancelRestart(id, script);
      if (waiting && !runner.forProject(id).some((r) => r.script === script && r.status === 'running')) return { ok: true };
      try {
        await runner.stop(id, script);
      } catch (err) {
        throw new HttpError(err.code === 'STILL_RUNNING' ? 500 : 409, err.message);
      }
      return { ok: true };
    },
    'GET /api/logs': (req, url) => ({ lines: runner.lines(url.searchParams.get('id'), url.searchParams.get('script')) }),
    // Scripts that exited with an error, newest first (output included, so the token is needed).
    'GET /api/failures': () => ({ failures: failures.list }),
    'POST /api/failures/clear': () => {
      failures.clear();
      return { ok: true };
    },

    'GET /api/ports': async () => ({ ports: await portsView() }),
    'GET /api/check': async (req, url) => {
      const target = toPort(url.searchParams.get('port'));
      const entry = (await system.listPorts()).find((p) => p.port === target);
      const v4 = !entry || entry.addresses.some((a) => a === '127.0.0.1' || a === '0.0.0.0');
      return { port: target, ...(await healthCheck(target, { host: v4 ? '127.0.0.1' : '::1', path: state.portSettings[target]?.healthPath })) };
    },
    'POST /api/kill': async (req) => {
      const body = await readJson(req);
      const targetPort = toPort(body.port);
      const pid = toInt(body.pid, 1, 2 ** 31 - 1, 'pid');
      // Re-check right before killing: the pid must still own that port (guards against PID reuse).
      const entry = (await system.listPorts()).find((p) => p.port === targetPort && p.pid === pid);
      if (!entry) throw new HttpError(409, `PID ${pid} is no longer listening on port ${targetPort}`);
      if (entry.protected) throw new HttpError(403, `Refusing to stop PID ${pid}: ${entry.protected}`);
      // A port the user protected is only stopped from a single, confirmed Stop (override).
      if (state.portSettings[targetPort]?.protect && body.override !== true) throw new HttpError(403, `Port ${targetPort} is protected in LocalHub`, { userProtected: true });
      try {
        const result = await system.killTree(pid);
        record('kill', { port: targetPort, pid, name: entry.name });
        return result;
      } catch (err) {
        if (err.code === 'PROTECTED') throw new HttpError(403, err.message);
        if (err.code === 'STILL_RUNNING') throw new HttpError(500, err.message);
        throw err;
      }
    },
    // Stops a running container that publishes a port, instead of killing Docker's port proxy.
    'POST /api/docker/stop': async (req) => {
      const { id } = await readJson(req);
      const container = (await system.readContainers()).find((c) => c.id === id && c.ports.length);
      if (!container) throw new HttpError(404, 'No running container with published ports has this id');
      try {
        await system.stopContainer(container.id);
      } catch (err) {
        throw new HttpError(500, `docker stop failed: ${err.stderr?.trim() || err.message}`);
      }
      record('container-stop', { name: container.name, image: container.image, port: container.ports[0] });
      return { ok: true, container };
    },
    'POST /api/labels': async (req) => {
      const body = await readJson(req);
      const target = toPort(body.port);
      const label = String(body.label ?? '').trim().slice(0, 80);
      if (label) state.labels[target] = label;
      else delete state.labels[target];
      save();
      return { labels: state.labels };
    },

    // Opens the project folder in the editor, or one of its files at a line (from a log line),
    // through the editor's URL scheme: no command line with the path in it.
    'POST /api/projects/editor': async (req) => {
      const body = await readJson(req);
      const p = getProject(body.id);
      const scheme = { vscode: 'vscode', cursor: 'cursor', windsurf: 'windsurf' }[settingsOf().editor] ?? 'vscode';
      let target = p.path;
      let at = '';
      if (body.file !== undefined) {
        if (typeof body.file !== 'string' || !body.file || body.file.length > 1000) throw new HttpError(400, 'file must be a path');
        target = path.resolve(p.path, body.file);
        const rel = path.relative(p.path, target);
        // Only files of this project: a log line could name anything.
        if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(target) || !fs.statSync(target).isFile()) throw new HttpError(404, `${body.file} is not a file in ${p.name || 'this project'}`);
        const num = (v) => (Number.isInteger(v) && v >= 1 && v <= 10_000_000 ? v : 1);
        at = `:${num(body.line)}:${num(body.col)}`;
      }
      // Every folder name encoded (a # or ? in a name would end the path); a drive letter stays as is.
      const file = target.split(/[\\/]/).map((seg) => (/^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg))).join('/');
      openUrl(`${scheme}://file/${file.startsWith('/') ? file.slice(1) : file}${at}`);
      return { ok: true, editor: settingsOf().editor };
    },
    'POST /api/projects/settings': async (req) => {
      const { id, ...rest } = await readJson(req);
      const p = getProject(id);
      applyPatch(p, validated(projectSettings, rest));
      save();
      routeCache = null;
      return { project: projectView(p) };
    },
    'POST /api/ports/settings': async (req) => {
      const { port: rawPort, label, ...rest } = await readJson(req);
      const target = toPort(rawPort);
      const patch = validated(portSettings, rest);
      if (label !== undefined) {
        const text = String(label ?? '').trim().slice(0, 80);
        if (text) state.labels[target] = text;
        else delete state.labels[target];
      }
      const next = applyPatch({ ...state.portSettings[target] }, patch);
      for (const [k, v] of Object.entries(next)) if (v === false) delete next[k];
      if (Object.keys(next).length) state.portSettings[target] = next;
      else delete state.portSettings[target];
      save();
      routeCache = null; // shares and addresses must see a new protection at once
      return { portSettings: state.portSettings[target] ?? {}, label: state.labels[target] ?? null };
    },
    // ---------- updates ----------
    'GET /api/updates': () => ({
      ...(updater ? updater.status() : { current: version, latest: null, checks: false }),
      autoUpdate: settingsOf().autoUpdate, canRestart: !!onRestart, releases: localChangelog(),
    }),
    'POST /api/updates/check': async () => {
      if (!updater) throw new HttpError(409, 'Update checks are off here (CI, NO_UPDATE_NOTIFIER or LOCALHUB_NO_UPDATE)');
      return checkForUpdate();
    },
    'POST /api/updates/install': async () => {
      if (!updater) throw new HttpError(409, 'Update checks are off here (CI, NO_UPDATE_NOTIFIER or LOCALHUB_NO_UPDATE)');
      await updater.installLatest().catch((err) => { throw new HttpError(err.manual ? 409 : 502, err.message); });
      record('update-installed', { version: updater.status().installed });
      return updater.status();
    },
    // Stops everything and hands over to the new version, which starts the same scripts again.
    'POST /api/updates/restart': () => {
      if (!onRestart) throw new HttpError(409, 'Restart LocalHub to use the new version');
      const resume = runner.running().map((r) => ({ id: r.projectId, script: r.script }));
      setTimeout(async () => {
        await shutdown().catch(() => {});
        onRestart(resume);
      }, 150);
      return { ok: true, scripts: resume.length };
    },
    'GET /api/settings': () => ({ settings: settingsOf() }),
    'POST /api/settings': async (req) => {
      const patch = validated(globalSettings, await readJson(req));
      let autostart = null;
      if (patch.startAtLogin != null) autostart = setAutostart(patch.startAtLogin);
      delete patch.startAtLogin; // lives in the system, not in config.json
      state.settings = applyPatch({ ...state.settings }, patch);
      runner.maxLines = settingsOf().logLines;
      save();
      return { settings: settingsOf(), autostart };
    },
    // ---------- sharing through Cloudflare Tunnel ----------
    'GET /api/shares': () => ({
      shares: shares.list(), cloudflared: !!findCloudflared(), installHint: installHint(), token: hasToken(),
      // 'local' when LocalHub downloaded it (it can update or remove that one); canDownload when Cloudflare publishes one for this system
      cloudflaredSource: !findCloudflared() ? null : findCloudflared() === localCloudflared() ? 'local' : 'system', canDownload: !!assetName(),
      hostnames: state.shareHostnames ?? [], domainPort: DOMAIN_PORT,
    }),
    'POST /api/shares': async (req) => {
      const body = await readJson(req);
      let target;
      let name;
      if (body.projectId !== undefined) {
        const p = getProject(body.projectId);
        name = p.displayName || p.name;
        target = { projectId: p.id };
        if (!(await resolveShare(target, true))) throw new HttpError(409, `${name} is not running: start it first`);
      } else {
        const port = toPort(body.port);
        await nameRoutes(true);
        const entry = routeCache.ports.find((x) => x.port === port);
        if (!entry) throw new HttpError(404, `Nothing is listening on port ${port}`);
        if (unshareable(entry)) throw new HttpError(403, `Port ${port} cannot be shared: ${entry.protected || (entry.userProtected ? 'it is protected in LocalHub' : 'it is not a dev server')}`);
        name = entry.project?.name || entry.label || entry.name || `:${port}`;
        target = { port };
      }
      const password = body.password === true ? newPassword() : body.password == null || body.password === false ? null : String(body.password);
      if (password !== null && (password.length < 4 || password.length > 128)) throw new HttpError(400, 'The password must be 4 to 128 characters');
      try {
        const share = await shares.start({ kind: body.kind === 'domain' ? 'domain' : 'quick', hostname: body.hostname, target, name, password, viewOnly: body.viewOnly === true, expiresIn: body.expiresIn ?? null });
        record('share-start', { project: name, url: share.url });
        return { share };
      } catch (err) {
        throw err instanceof ShareError ? new HttpError(400, err.message) : err;
      }
    },
    'POST /api/shares/stop': async (req) => {
      const { id } = await readJson(req);
      if (!shares.stop(String(id))) throw new HttpError(404, 'No such share');
      return { ok: true };
    },
    // The own-domain tunnel: the token (write only) and saved hostname -> project pairs.
    // Downloads cloudflared into LocalHub's folder; progress goes out as 'cloudflared' events.
    'POST /api/cloudflared/install': async () => {
      installing ??= installCloudflared({ onProgress: (p) => broadcast('cloudflared', p) })
        .catch((err) => { throw err instanceof InstallError ? new HttpError(502, err.message) : err; })
        .finally(() => { installing = null; });
      const result = await installing;
      broadcast('shares', { shares: shares.list() });
      return { cloudflared: result };
    },
    'POST /api/cloudflared/remove': () => {
      removeCloudflared();
      return { ok: true };
    },
    'POST /api/tunnel': async (req) => {
      const body = await readJson(req);
      try {
        if (body.forget === true) forgetToken();
        else if (body.token !== undefined) saveToken(body.token);
      } catch (err) {
        throw err instanceof ShareError ? new HttpError(400, err.message) : err;
      }
      if (body.hostnames !== undefined) {
        if (!Array.isArray(body.hostnames) || body.hostnames.length > 50) throw new HttpError(400, 'hostnames must be a list');
        state.shareHostnames = body.hostnames.map((h) => {
          if (!validHostname(h?.hostname)) throw new HttpError(400, `${h?.hostname} is not a domain name`);
          getProject(h.projectId);
          return { hostname: String(h.hostname).toLowerCase(), projectId: h.projectId };
        });
        save();
      }
      return { token: hasToken(), hostnames: state.shareHostnames ?? [] };
    },
    'GET /api/network': () => ({ networks: localNetworks() }),
    'GET /api/system': () => systemView(),
    'GET /api/activity': () => ({ activity }),
    'POST /api/scan': async (req) => {
      const body = await readJson(req);
      const ports = body.ports === undefined ? settingsOf().scanPorts : Array.isArray(body.ports) ? body.ports.map(toPort) : null;
      if (ports === null) throw new HttpError(400, 'ports must be an array');
      // Progress goes to every open panel and terminal UI as 'scan' events, at most ten a second.
      const found = new Set();
      let sentAt = 0;
      const onProgress = (p) => {
        if (p.open) found.add(p.index);
        if (p.done < p.total && !p.open && Date.now() - sentAt < 100) return;
        sentAt = Date.now();
        broadcast('scan', { done: p.done, total: p.total, hosts: p.hosts, perHost: p.total / p.hosts, found: [...found] });
      };
      try {
        return await scanNetwork({ cidr: body.cidr || undefined, ports, onProgress });
      } catch (err) {
        throw new HttpError(err.code === 'BUSY' ? 409 : 400, err.message);
      }
    },
  };

  function events(req, res, url) {
    if (!tokenOk(url.searchParams.get('token'))) throw new HttpError(403, 'Missing or invalid token');
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
  }

  async function handle(req, res) {
    if (!hosts.has(req.headers.host)) throw new HttpError(403, 'Invalid Host header');
    const url = new URL(req.url, 'http://127.0.0.1');

    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      /** @type {Buffer | string} */
      let body = FILES.get(file);
      if (file === 'index.html') body = body.toString('utf8').replace('%%TOKEN%%', token);
      return send(res, 200, body, type);
    }
    if (req.method === 'GET' && url.pathname === '/api/events') return events(req, res, url);
    // QR code (SVG) for opening a dev server on a phone; only http://<private IPv4>:<port>/.
    if (req.method === 'GET' && url.pathname === '/api/qr') {
      const text = url.searchParams.get('text') || '';
      let target;
      try {
        target = new URL(text);
      } catch { /* checked below */ }
      if (!target || target.protocol !== 'http:' || !isPrivate(target.hostname) || !target.port || target.pathname !== '/' || target.search || target.hash || target.href !== text) throw new HttpError(400, 'Only http://<private address>:<port>/ links');
      return send(res, 200, qrSvg(text), 'image/svg+xml');
    }

    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw new HttpError(404, 'Not found');
    if (req.method !== 'GET') checkWrite(req);
    // Output, failures, shares and activity (which names share addresses) need the token too.
    else if (['/api/logs', '/api/failures', '/api/shares', '/api/activity'].includes(url.pathname) && !tokenOk(req.headers['x-localhub-token'])) throw new HttpError(403, 'Missing or invalid token');
    send(res, 200, await route(req, url));
  }

  // Route table for name.localhost, read from the ports at most every 2 s (500 ms when a
  // request asks for fresh data because its project looked stopped).
  let routeCache = null;
  let routeRead = null;
  function nameRoutes(fresh = false) {
    const age = routeCache ? Date.now() - routeCache.at : Infinity;
    if (age < (fresh ? 500 : 2000)) return Promise.resolve(routeCache.table);
    routeRead ??= portsView()
      .then((ports) => (routeCache = { at: Date.now(), table: routeTable(ports, state.projects), ports }).table)
      .finally(() => { routeRead = null; });
    return routeRead;
  }
  const gateway = createGateway({ routes: nameRoutes, panelUrl: () => `http://127.0.0.1:${port}/` });
  const forProject = (req) => {
    const name = hostName(req.headers.host);
    return name !== null && name !== 'localhub';
  };

  function onRequest(req, res) {
    if (forProject(req)) return void gateway.handleRequest(req, res).catch(() => res.destroy());
    handle(req, res).catch((err) => {
      const known = err instanceof HttpError;
      if (!known) console.error('[localhub]', err);
      if (!res.headersSent) send(res, known ? err.status : 500, { error: known ? err.message : 'Internal error', ...(known && err.extra) });
    });
  }
  function onUpgrade(req, socket, head) {
    if (forProject(req)) return void gateway.handleUpgrade(req, socket, head).catch(() => socket.destroy());
    socket.destroy();
  }

  const server = http.createServer(onRequest);
  server.on('upgrade', onUpgrade);
  server.requestTimeout = 60000;
  if (autoStart) {
    server.once('listening', () => {
      // After an update: the scripts the previous version had running.
      const resumed = new Set();
      let resume = [];
      try {
        resume = JSON.parse(process.env.LOCALHUB_RESUME || '[]');
      } catch {}
      delete process.env.LOCALHUB_RESUME; // not for the scripts' own environment
      for (const r of Array.isArray(resume) ? resume.slice(0, 100) : []) {
        const p = state.projects.find((x) => x.id === r?.id);
        if (!p || typeof r.script !== 'string') continue;
        resumed.add(p.id);
        startScript(p, r.script).catch((err) => record('autostart-failed', { project: p.name, projectId: p.id, script: r.script, error: err.message }));
      }
      for (const p of state.projects) {
        if (!p.autoStart || resumed.has(p.id)) continue;
        const info = infoOf(p);
        const script = p.defaultScript && Object.hasOwn(info.tasks, p.defaultScript) ? p.defaultScript : info.main;
        if (script) startScript(p, script).catch((err) => record('autostart-failed', { project: p.name, projectId: p.id, script, error: err.message }));
      }
    });
  }

  // HTTPS once `lochub trust` made the certificate authority. The panel port serves both:
  // a TLS connection starts with byte 0x16, a plain HTTP request with a letter.
  const ca = loadCa();
  const tlsOpts = ca && tlsOptions(ca);
  if (tlsOpts) {
    const secure = https.createServer(tlsOpts, onRequest);
    secure.on('upgrade', onUpgrade);
    const plain = server.listeners('connection');
    server.removeAllListeners('connection');
    server.on('connection', (socket) => {
      socket.on('error', () => socket.destroy());
      socket.setTimeout(30000, () => socket.destroy()); // connected but silent
      socket.once('data', (chunk) => {
        socket.setTimeout(0);
        socket.pause();
        socket.unshift(chunk);
        if (chunk[0] === 0x16) secure.emit('connection', socket);
        else for (const listener of plain) listener.call(server, socket);
        process.nextTick(() => socket.resume());
      });
    });
  }

  // Ports 80 and 443 as well, so addresses need no port. LOCALHUB_GATEWAY_PORTS=0 skips them.
  /** @type {http.Server[]} */
  const extra = [];
  // https: whether addresses use HTTPS (the authority is trusted), and on which port.
  const gatewayPorts = { http: null, https: null, tls: !!tlsOpts && isTrusted() };
  if (publicPorts && process.env.LOCALHUB_GATEWAY_PORTS !== '0' && settingsOf().gatewayPorts) {
    server.once('listening', async () => {
      const plainServers = await listenLoopback(80, onRequest, onUpgrade);
      if (plainServers.length) gatewayPorts.http = 80;
      const tlsServers = tlsOpts ? await listenLoopback(443, onRequest, onUpgrade, () => https.createServer(tlsOpts)) : [];
      if (tlsServers.length) gatewayPorts.https = 443;
      extra.push(...plainServers, ...tlsServers);
    });
  }
  const heartbeat = setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);
  heartbeat.unref();
  const machineTimer = setInterval(sampleMachine, 5000);
  machineTimer.unref();
  /** @type {NodeJS.Timeout[]} */
  const updateTimers = [];
  if (updater) {
    server.once('listening', () => {
      const first = setTimeout(() => checkForUpdate().catch(() => {}), (/** @type {any} */ (updates)?.firstCheckMs) || 5000);
      const every = setInterval(() => checkForUpdate().catch(() => {}), 6 * 3600 * 1000);
      first.unref();
      every.unref();
      updateTimers.push(first, every);
    });
  }

  // Stops every script LocalHub started, then closes the server.
  const shutdown = async () => {
    clearInterval(heartbeat);
    clearInterval(machineTimer);
    for (const t of updateTimers) clearTimeout(t);
    for (const res of clients) res.end();
    shares.stopAll();
    await runner.stopAll();
    // close() waits for every open connection; a client still polling (or a keep-alive socket
    // busy with a slow request) would hold it forever, so they are cut once nothing is left to answer.
    await Promise.all([server, ...extra].map((s) => new Promise((r) => {
      s.close(r);
      s.closeAllConnections?.();
    })));
  };
  return Object.assign(server, { shutdown, gatewayPorts });
}

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    for (const v of Object.values(c.times)) total += v;
  }
  return { idle, total };
}

export { createServer, LOCALES };
