// OS access: listening TCP ports, process table, and safe process-tree termination.
// Every external command runs through execFile with an argument array (no shell).

import { execFile, spawn } from 'node:child_process';
import path from 'node:path';

const IS_WIN = process.platform === 'win32';

function run(cmd, args, { timeout = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        return reject(err);
      }
      resolve(stdout);
    });
  });
}

// ---------- parsers (pure, unit-tested with fixtures) ----------

function splitHostPort(s) {
  const i = s.lastIndexOf(':');
  if (i < 0) return null;
  const port = Number(s.slice(i + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  let address = s.slice(0, i).replace(/^\[|\]$/g, '');
  if (address === '*') address = '0.0.0.0';
  return { address, port };
}

// `netstat -ano`. The state column is localized (e.g. on Turkish Windows), so it is
// ignored: a TCP socket is listening when its foreign address is 0.0.0.0:0 or [::]:0.
function parseNetstat(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] !== 'TCP' || parts.length < 4) continue;
    if (parts[2] !== '0.0.0.0:0' && parts[2] !== '[::]:0') continue;
    const local = splitHostPort(parts[1]);
    const pid = Number(parts[parts.length - 1]);
    if (local && Number.isInteger(pid)) out.push({ ...local, pid });
  }
  return out;
}

// `ss -ltnpH` (Linux). pid is null when the socket belongs to another user.
function parseSs(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const local = splitHostPort(parts[3]);
    if (!local) continue;
    const pids = [...line.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1]));
    if (pids.length === 0) out.push({ ...local, pid: null });
    for (const pid of new Set(pids)) out.push({ ...local, pid });
  }
  return out;
}

// `lsof -nP -iTCP -sTCP:LISTEN -F pn` (macOS, Linux fallback).
function parseLsof(text) {
  const out = [];
  let pid = null;
  for (const line of text.split(/\r?\n/)) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    else if (line[0] === 'n') {
      const local = splitHostPort(line.slice(1));
      if (local && pid) out.push({ ...local, pid });
    }
  }
  return out;
}

// ps etime: [[dd-]hh:]mm:ss -> seconds
function parseEtime(s) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(s.trim());
  if (!m) return null;
  const [, d = 0, h = 0, min, sec] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec);
}

// Cumulative CPU time from `ps -o time`: [[dd-]hh:]mm:ss, with a fraction on macOS. Seconds.
function parseCpuTime(s) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(String(s).trim());
  if (!m) return null;
  const [, d = 0, h = 0, min, sec] = m;
  return ((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec);
}

// `ps -A -o pid=,ppid=,rss=,etime=,time=,args=` and `ps -A -o pid=,comm=` (comm may contain spaces, so it is last).
function parsePs(argsText, commText) {
  const names = new Map();
  for (const line of commText.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (m) names.set(Number(m[1]), path.basename(m[2].trim()));
  }
  const procs = new Map();
  for (const line of argsText.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s?(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    procs.set(pid, {
      pid,
      ppid: Number(m[2]),
      name: names.get(pid) || path.basename(m[6].split(' ')[0] || ''),
      cmd: m[6] || null,
      uptime: parseEtime(m[4]),
      memory: Number(m[3]) * 1024,
      cpu: parseCpuTime(m[5]),
    });
  }
  return procs;
}

function parseWinProcs(json) {
  const procs = new Map();
  const list = JSON.parse(json || '[]');
  for (const p of Array.isArray(list) ? list : [list]) {
    procs.set(p.pid, { pid: p.pid, ppid: p.ppid, name: p.name, cmd: p.cmd || null, uptime: p.up ?? null, memory: p.mem ?? null, cpu: p.cpu ?? null });
  }
  return procs;
}

// ---------- readers ----------

// Output encoding is forced to UTF-8 so non-ASCII process names survive on localized Windows.
const WIN_PROCS_PS = [
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  '$now=Get-Date',
  '@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate,WorkingSetSize,KernelModeTime,UserModeTime | ForEach-Object {',
  '@{pid=[int]$_.ProcessId;ppid=[int]$_.ParentProcessId;name=$_.Name;cmd=$_.CommandLine;',
  'up=$(if($_.CreationDate){[int64]($now-$_.CreationDate).TotalSeconds}else{$null});mem=[int64]$_.WorkingSetSize;',
  'cpu=[math]::Round(([double]$_.KernelModeTime+[double]$_.UserModeTime)/1e7,2)}', // seconds of CPU so far
  '}) | ConvertTo-Json -Compress',
].join('\n');

async function readListening() {
  if (IS_WIN) return parseNetstat(await run('netstat', ['-ano']));
  if (process.platform === 'linux') {
    try {
      return parseSs(await run('ss', ['-ltnpH']));
    } catch {
      // ss missing: fall through to lsof
    }
  }
  try {
    return parseLsof(await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn']));
  } catch (err) {
    if (err.code === 1 && !err.stderr) return []; // lsof exits 1 when nothing matches
    // Neither tool is there (a slim container or distribution): say which one to install.
    if (err.code === 'ENOENT') {
      throw new Error(process.platform === 'linux'
        ? 'Listing ports needs ss or lsof, and neither is installed. Install one, for example: sudo apt install iproute2 (or lsof)'
        : 'Listing ports needs lsof, which is not installed');
    }
    throw err;
  }
}

// Starting PowerShell costs about 300 ms, more than the query itself, so one instance is kept
// running and fed scripts on stdin. Each script is sent as one base64 line (PowerShell reads
// stdin line by line) and its output ends at a random marker line. Requests run one at a time.
// The pipes are unref'd while idle, so a one-shot CLI command still exits; PowerShell exits
// on its own when stdin closes.
const shell = { child: null, queue: Promise.resolve() };

function startShell() {
  const marker = `__localhub_${process.pid}_${Math.random().toString(36).slice(2)}__`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true });
  const sh = { child, marker, buf: '', pending: null };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    sh.buf += d;
    const end = sh.buf.indexOf(marker);
    if (end < 0 || !sh.pending) return;
    const out = sh.buf.slice(0, end);
    sh.buf = '';
    sh.pending.resolve(out);
  });
  child.stderr.resume(); // errors show up as missing output; drain so the pipe never blocks
  const fail = (err) => {
    if (shell.child === sh) shell.child = null;
    sh.pending?.reject(err);
  };
  child.on('error', fail);
  child.on('exit', () => fail(new Error('PowerShell exited')));
  child.stdin.write('[Console]::OutputEncoding=[Text.Encoding]::UTF8\n');
  return sh;
}

function idle(sh, isIdle) {
  for (const s of [sh.child.stdout, sh.child.stderr, sh.child.stdin]) isIdle ? s.unref?.() : s.ref?.();
  isIdle ? sh.child.unref() : sh.child.ref();
}

function powershell(script, { timeout = 10000 } = {}) {
  const job = shell.queue.then(() => new Promise((resolve, reject) => {
    shell.child ??= startShell();
    const sh = shell.child;
    const timer = setTimeout(() => {
      sh.child.kill();
      reject(new Error('PowerShell did not answer in time'));
    }, timeout);
    sh.pending = {
      resolve: (out) => { clearTimeout(timer); sh.pending = null; idle(sh, true); resolve(out); },
      reject: (err) => { clearTimeout(timer); sh.pending = null; reject(err); },
    };
    idle(sh, false);
    const b64 = Buffer.from(script, 'utf8').toString('base64');
    // finally: the marker is written even when the script throws, so a failed read ends at once.
    sh.child.stdin.write(`try { Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))) } finally { Write-Output '${sh.marker}' }\n`);
  }));
  shell.queue = job.catch(() => {});
  return job;
}

async function readProcesses() {
  if (IS_WIN) {
    // A broken persistent shell falls back to a fresh PowerShell for this read.
    // No output means the query failed (there is always a process list).
    const json = await powershell(WIN_PROCS_PS)
      .then((out) => (out.trim() ? out : Promise.reject(new Error('no output'))))
      .catch(() => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_PROCS_PS]));
    return parseWinProcs(json);
  }
  const [argsText, commText] = await Promise.all([
    run('ps', ['-A', '-o', 'pid=,ppid=,rss=,etime=,time=,args=']),
    run('ps', ['-A', '-o', 'pid=,comm=']),
  ]);
  return parsePs(argsText, commText);
}

// One snapshot at a time; concurrent callers share the in-flight read.
let inflight = null;
function snapshot() {
  inflight ??= Promise.all([readListening(), readProcesses()])
    .then(([sockets, procs]) => ({ sockets, procs }))
    .finally(() => { inflight = null; });
  return inflight;
}

// Opens a folder in the system file manager. Best effort: explorer.exe exits 1 even on success.
function openPath(target) {
  const cmd = IS_WIN ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  execFile(cmd, [target], { windowsHide: false }, () => {});
}

// Opens a URL in the default browser. Best effort: callers also print the URL.
function openUrl(url) {
  const [cmd, args] = IS_WIN ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  execFile(cmd, args, () => {});
}

// ---------- Docker ----------

// Processes that publish container ports on the host. Killing them stops Docker (or every
// container), so LocalHub stops the container instead.
const DOCKER_PROCESS = /^(com\.docker\.backend|com\.docker\.vpnkit|vpnkit|docker-proxy|wslrelay)(\.exe)?$/i;
const isDockerProcess = (name) => DOCKER_PROCESS.test(name || '');

// `docker ps --format '{{json .}}'`: one JSON object per line. Ports look like
// "0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 6379/tcp" (unpublished ports have no "->").
function parseDockerPs(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const c = JSON.parse(line);
      const ports = [...new Set([...String(c.Ports || '').matchAll(/:(\d+)->\d+\/tcp/g)].map((m) => Number(m[1])))];
      // Compose writes its project folder and service name into the container's labels.
      const label = (k) => new RegExp(`(?:^|,)${k.replace(/\./g, '\\.')}=([^,]*)`).exec(String(c.Labels || ''))?.[1] || null;
      out.push({
        id: String(c.ID), name: String(c.Names || '').split(',')[0], image: String(c.Image || ''), ports,
        composeDir: label('com.docker.compose.project.working_dir'), service: label('com.docker.compose.service'),
      });
    } catch {
      // not JSON (older docker or an error line): skip
    }
  }
  return out;
}

// Running containers; empty when Docker is not installed or not running.
async function readContainers() {
  try {
    return parseDockerPs(await run('docker', ['ps', '--format', '{{json .}}'], { timeout: 5000 }));
  } catch {
    return [];
  }
}

async function stopContainer(id) {
  if (!/^[0-9a-f]{12,64}$/.test(String(id))) throw new Error('Invalid container id');
  await run('docker', ['stop', id], { timeout: 60000 });
}

// ---------- protection ----------

const PROTECTED_NAMES = new Set([
  // Windows
  'system', 'idle', 'registry', 'smss.exe', 'csrss.exe', 'wininit.exe', 'winlogon.exe', 'services.exe',
  'lsass.exe', 'lsaiso.exe', 'svchost.exe', 'dwm.exe', 'explorer.exe', 'spoolsv.exe', 'fontdrvhost.exe',
  'msmpeng.exe', 'memcompression', 'sihost.exe', 'taskhostw.exe', 'conhost.exe',
  // macOS
  'launchd', 'kernel_task', 'windowserver', 'loginwindow', 'mdnsresponder', 'configd', 'sshd',
  // Linux
  'systemd', 'init', 'kthreadd', 'dbus-daemon', 'networkmanager', 'systemd-resolved', 'xorg', 'gnome-shell',
]);

// LocalHub itself and the chain of processes that launched it (shell, terminal) are never killed.
function selfChain(procs) {
  const chain = new Set([process.pid]);
  let cur = procs.get(process.pid)?.ppid ?? process.ppid;
  while (cur && !chain.has(cur)) {
    chain.add(cur);
    cur = procs.get(cur)?.ppid;
  }
  return chain;
}

function protectionReason(pid, procs, chain = selfChain(procs)) {
  if (!Number.isInteger(pid) || pid <= (IS_WIN ? 4 : 1)) return 'system process';
  if (chain.has(pid)) return 'LocalHub or the terminal that started it';
  const name = procs.get(pid)?.name?.toLowerCase();
  if (name && PROTECTED_NAMES.has(name)) return `protected system process (${procs.get(pid).name})`;
  if (isDockerProcess(name)) return 'Docker: stop the container instead';
  return null;
}

// ---------- listing ----------

async function listPorts(snap) {
  const { sockets, procs } = snap || await snapshot();
  const chain = selfChain(procs);
  const byKey = new Map();
  for (const s of sockets) {
    const key = `${s.port}/${s.pid}`;
    if (!byKey.has(key)) {
      const p = s.pid != null ? procs.get(s.pid) : null;
      byKey.set(key, {
        port: s.port,
        pid: s.pid,
        addresses: [],
        name: p?.name ?? null,
        cmd: p?.cmd ?? null,
        ppid: p?.ppid ?? null,
        uptime: p?.uptime ?? null,
        memory: p?.memory ?? null,
        protected: s.pid == null ? 'unknown owner' : protectionReason(s.pid, procs, chain),
      });
    }
    const entry = byKey.get(key);
    if (!entry.addresses.includes(s.address)) entry.addresses.push(s.address);
  }
  return [...byKey.values()].sort((a, b) => a.port - b.port || a.pid - b.pid);
}

// ---------- termination ----------

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

// A child must be younger than its parent: on Windows a ppid can point to a dead process
// whose PID was reused, which would otherwise pull unrelated processes into the tree.
function descendants(pid, procs) {
  const tree = [pid];
  for (let i = 0; i < tree.length; i++) {
    const parentUp = procs.get(tree[i])?.uptime;
    for (const p of procs.values()) {
      if (p.ppid !== tree[i] || tree.includes(p.pid)) continue;
      if (parentUp != null && p.uptime != null && p.uptime > parentUp) continue;
      tree.push(p.pid);
    }
  }
  return tree;
}

async function waitForExit(pids, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!pids.some(isAlive)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return !pids.some(isAlive);
}

// Returns false when the OS refused the graceful request outright.
async function signal(pids, force) {
  if (IS_WIN) {
    // Without /F, taskkill asks windows to close; console apps (node, python) refuse and need /F.
    const args = pids.flatMap((p) => ['/PID', String(p)]);
    return run('taskkill', force ? [...args, '/F'] : args).then(() => true, () => false);
  }
  for (const p of pids) {
    try { process.kill(p, force ? 'SIGKILL' : 'SIGTERM'); } catch { /* already gone */ }
  }
  return true;
}

// Adds to `known` (pid -> { start, depth }) every process whose parent is already known and
// that started after it. Dead parents stay in `known`, so children spawned while the tree was
// being stopped are still found (Windows keeps the dead parent's PID as ppid). Start times
// come from whole-second uptimes, hence the slack.
function growTree(known, procs, at, chain) {
  let added = true;
  while (added) {
    added = false;
    for (const p of procs.values()) {
      if (known.has(p.pid) || !known.has(p.ppid) || chain.has(p.pid)) continue;
      const start = p.uptime == null ? null : at - p.uptime * 1000;
      const parent = known.get(p.ppid);
      if (start != null && parent.start != null && start < parent.start - 2000) continue; // PID reuse
      known.set(p.pid, { start, depth: parent.depth + 1, name: p.name });
      added = true;
    }
  }
}

// conhost.exe is the console window host of a Windows process tree. It exits on its own once
// its processes are gone; killing it first closes the console, which ends intermediate cmd.exe
// shells and leaves their children orphaned. So it is never signalled.
const targets = (known) => [...known]
  .filter(([, v]) => !/^conhost\.exe$/i.test(v.name || ''))
  .sort((a, b) => b[1].depth - a[1].depth) // deepest first: a parent never dies before its children
  .map(([pid]) => pid);

// Stops pid and every descendant: graceful first, forced after `graceMs`. Reads a fresh process
// table, stops children before parents, and re-reads the table to catch children spawned while
// stopping.
async function killTree(pid, { graceMs = 3000 } = {}) {
  let at = Date.now();
  let procs = await readProcesses();
  const chain = selfChain(procs);
  const reason = protectionReason(pid, procs, chain);
  if (reason) {
    throw Object.assign(new Error(`Refusing to stop PID ${pid}: ${reason}`), { code: 'PROTECTED' });
  }
  const root = procs.get(pid);
  const known = new Map([[pid, { start: root?.uptime == null ? null : at - root.uptime * 1000, depth: 0, name: root?.name }]]);
  growTree(known, procs, at, chain);

  // A tree that is still starting (e.g. npm -> cmd -> node) must not be cut mid-way: an
  // intermediate shell that has not been seen yet exits when its parent dies and its child
  // becomes unreachable. Wait until the tree stops growing (only for very young trees).
  for (let i = 0; i < 4; i++) {
    const young = [...known.values()].some((v) => v.start != null && at - v.start < 2000);
    if (!young && i > 0) break;
    await new Promise((r) => setTimeout(r, 400));
    const size = known.size;
    at = Date.now();
    procs = await readProcesses();
    growTree(known, procs, at, chain);
    if (known.size === size && !young) break;
  }

  let forced = false;
  const accepted = await signal(targets(known), false);
  if (!(await waitForExit(targets(known), accepted ? graceMs : 300))) forced = true;

  // A PID of the tree that has exited may already belong to another, unrelated process: a PID
  // only counts while the process holding it started when the one LocalHub saw did.
  const same = (p) => {
    const was = known.get(p);
    const now = procs.get(p);
    if (!now) return false;
    if (was.start == null || now.uptime == null) return true;
    return Math.abs(at - now.uptime * 1000 - was.start) < 2500;
  };
  for (let round = 0; round < 5; round++) {
    at = Date.now();
    procs = await readProcesses();
    if (round > 0) growTree(known, procs, at, chain);
    const alive = targets(known).filter((p) => isAlive(p) && same(p));
    if (alive.length === 0) {
      if (round > 0) break; // always re-read once: a child may have started meanwhile
      continue;
    }
    forced = true;
    await signal(alive, true);
    await waitForExit(alive, 3000);
  }
  const tree = [...known.keys()];
  at = Date.now();
  procs = await readProcesses();
  if (targets(known).some((p) => isAlive(p) && same(p))) {
    throw Object.assign(new Error(`PID ${pid} or a child is still running (permission denied?)`), { code: 'STILL_RUNNING' });
  }
  return { pid, tree, forced };
}

export {
  listPorts, killTree, snapshot, protectionReason, selfChain, isAlive, openPath, openUrl,
  isDockerProcess, parseDockerPs, readContainers, stopContainer,
  parseNetstat, parseSs, parseLsof, parsePs, parseEtime, parseCpuTime, parseWinProcs, descendants,
};
