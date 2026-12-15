'use strict';
// OS access: listening TCP ports, process table, and safe process-tree termination.
// Every external command runs through execFile with an argument array (no shell).

const { execFile } = require('node:child_process');
const path = require('node:path');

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

// `ps -A -o pid=,ppid=,rss=,etime=,args=` and `ps -A -o pid=,comm=` (comm may contain spaces, so it is last).
function parsePs(argsText, commText) {
  const names = new Map();
  for (const line of commText.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (m) names.set(Number(m[1]), path.basename(m[2].trim()));
  }
  const procs = new Map();
  for (const line of argsText.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s?(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    procs.set(pid, {
      pid,
      ppid: Number(m[2]),
      name: names.get(pid) || path.basename(m[5].split(' ')[0] || ''),
      cmd: m[5] || null,
      uptime: parseEtime(m[4]),
      memory: Number(m[3]) * 1024,
    });
  }
  return procs;
}

function parseWinProcs(json) {
  const procs = new Map();
  const list = JSON.parse(json || '[]');
  for (const p of Array.isArray(list) ? list : [list]) {
    procs.set(p.pid, { pid: p.pid, ppid: p.ppid, name: p.name, cmd: p.cmd || null, uptime: p.up ?? null, memory: p.mem ?? null });
  }
  return procs;
}

// ---------- readers ----------

// Output encoding is forced to UTF-8 so non-ASCII process names survive on localized Windows.
const WIN_PROCS_PS = [
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  '$now=Get-Date',
  '@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate,WorkingSetSize | ForEach-Object {',
  '@{pid=[int]$_.ProcessId;ppid=[int]$_.ParentProcessId;name=$_.Name;cmd=$_.CommandLine;',
  'up=$(if($_.CreationDate){[int64]($now-$_.CreationDate).TotalSeconds}else{$null});mem=[int64]$_.WorkingSetSize}',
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
    throw err;
  }
}

async function readProcesses() {
  if (IS_WIN) {
    return parseWinProcs(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_PROCS_PS]));
  }
  const [argsText, commText] = await Promise.all([
    run('ps', ['-A', '-o', 'pid=,ppid=,rss=,etime=,args=']),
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
  return null;
}

// ---------- listing ----------

async function listPorts() {
  const { sockets, procs } = await snapshot();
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

// Stops pid and every descendant: graceful first, forced after `graceMs`.
// The tree is captured up front so children are not orphaned when the parent exits first.
async function killTree(pid, { graceMs = 3000 } = {}) {
  const { procs } = await snapshot();
  const chain = selfChain(procs);
  const reason = protectionReason(pid, procs, chain);
  if (reason) {
    const err = new Error(`Refusing to stop PID ${pid}: ${reason}`);
    err.code = 'PROTECTED';
    throw err;
  }
  const tree = descendants(pid, procs).filter((p) => !chain.has(p));
  const accepted = await signal(tree, false);
  if (await waitForExit(tree, accepted ? graceMs : 300)) return { pid, tree, forced: false };
  await signal(tree.filter(isAlive), true);
  if (await waitForExit(tree, 3000)) return { pid, tree, forced: true };
  const err = new Error(`PID ${pid} is still running (permission denied?)`);
  err.code = 'STILL_RUNNING';
  throw err;
}

module.exports = {
  listPorts, killTree, snapshot, protectionReason, selfChain, isAlive,
  parseNetstat, parseSs, parseLsof, parsePs, parseEtime, parseWinProcs, descendants,
};
