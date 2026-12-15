#!/usr/bin/env node

import { parseArgs } from 'node:util';
import { execFile } from 'node:child_process';
import readline from 'node:readline/promises';
import { readFileSync } from 'node:fs';
import * as system from '../src/system.js';
import { annotate } from '../src/insights.js';
import { scanNetwork, localNetworks } from '../src/net.js';
import * as config from '../src/config.js';
import { createServer } from '../src/server.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const DEFAULT_PORT = 7709;

const HELP = `LocalHub ${version} - run and manage your local dev projects and ports from one panel

Usage (localhub works as an alias of lochub):
  lochub [--port <n>] [--no-open]   Start the panel (http://127.0.0.1:${DEFAULT_PORT})
  lochub ports [--json]             List listening TCP ports and their processes
  lochub kill <port> [--yes]        Stop the process tree listening on <port>
  lochub scan [<cidr>] [--ports a,b] Find open dev ports on your local network (private ranges only)

Options:
  --port <n>   Panel port (default ${DEFAULT_PORT}); ports/kill use a running panel's data
  --no-open    Do not open the browser
  --json       Machine-readable output
  --ports      Comma-separated ports for scan (default: common dev ports)
  -y, --yes    Do not ask for confirmation
  -h, --help   Show this help
  -v, --version`;

function fail(message) {
  console.error(`localhub: ${message}`);
  process.exit(1);
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  execFile(cmd, args, () => {}); // best effort: the URL is printed anyway
}

function formatBytes(n) {
  return n == null ? '-' : n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20)} MB`;
}

function formatUptime(s) {
  if (s == null) return '-';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

function printTable(rows) {
  const cols = ['PORT', 'PID', 'PROCESS', 'SOURCE', 'PROJECT', 'UPTIME', 'MEMORY', 'ADDRESS'];
  const data = rows.map((p) => [
    String(p.port), String(p.pid ?? '-'), p.name ?? '-', p.source + (p.stale ? ' (stale)' : ''), p.label || p.project?.name || '-',
    formatUptime(p.uptime), formatBytes(p.memory), p.addresses.join(', '),
  ]);
  const width = cols.map((c, i) => Math.max(c.length, ...data.map((r) => r[i].length)));
  for (const r of [cols, ...data]) console.log(r.map((v, i) => v.padEnd(width[i])).join('  ').trimEnd());
}

// A running panel knows which ports its own scripts hold; ask it first so both views agree.
async function panelPorts(port) {
  if (!(await isLocalHub(port))) return null;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ports`, { signal: AbortSignal.timeout(15000) });
    const body = await res.json();
    return res.ok && Array.isArray(body.ports) ? body.ports : null;
  } catch {
    return null;
  }
}

async function annotatedPorts(flags) {
  const panel = await panelPorts(flags.port === undefined ? DEFAULT_PORT : Number(flags.port));
  if (panel) return panel;
  const snap = await system.snapshot();
  const { projects, labels } = config.load();
  return annotate(await system.listPorts(snap), { procs: snap.procs, runs: [], projects, labels });
}

async function cmdPorts(flags) {
  const ports = await annotatedPorts(flags);
  if (flags.json) return console.log(JSON.stringify(ports, null, 2));
  if (ports.length === 0) return console.log('No listening TCP ports found.');
  printTable(ports);
}

async function cmdKill(arg, flags) {
  if (!/^\d+$/.test(arg || '') || Number(arg) < 1 || Number(arg) > 65535) fail('kill needs a port number (1-65535)');
  const port = Number(arg);
  const owners = (await annotatedPorts(flags)).filter((p) => p.port === port);
  if (owners.length === 0) fail(`nothing is listening on port ${port}`);

  for (const o of owners) {
    console.log(`Port ${port}: PID ${o.pid ?? '?'} ${o.name ?? ''} [${o.source}]${o.project ? ` project: ${o.project.name}` : ''}${o.cmd ? `\n  ${o.cmd}` : ''}`);
    if (o.protected) fail(`refusing to stop PID ${o.pid}: ${o.protected}`);
  }
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail('confirmation needed: run in a terminal or pass --yes');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`Stop ${owners.length > 1 ? 'these processes' : 'this process'} and its children? [y/N] `);
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('Cancelled.');
  }
  for (const o of owners) {
    const r = await system.killTree(o.pid);
    console.log(`Stopped PID ${o.pid}${r.tree.length > 1 ? ` and ${r.tree.length - 1} child process(es)` : ''}${r.forced ? ' (forced)' : ''}.`);
  }
}

async function cmdScan(cidr, flags) {
  const ports = flags.ports ? flags.ports.split(',').map((p) => Number(p.trim())) : undefined;
  const target = cidr || localNetworks()[0]?.cidr;
  if (!flags.json) console.log(`Scanning ${target || 'local network'} ...`);
  const result = await scanNetwork({ cidr, ports });
  if (flags.json) return console.log(JSON.stringify(result, null, 2));
  if (result.hosts.length === 0) return console.log(`No open ports found (${result.ms} ms).`);
  for (const h of result.hosts) console.log(`${h.host.padEnd(16)} ${(h.hostname || '').padEnd(28)} ${h.ports.join(', ')}`);
  console.log(`${result.hosts.length} host(s), ${result.ms} ms`);
}

async function isLocalHub(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return (await res.json()).app === 'localhub';
  } catch {
    return false;
  }
}

function cmdServe(flags) {
  const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be 1-65535');
  const url = `http://127.0.0.1:${port}/`;
  const server = createServer({ port, version });

  server.on('error', async (/** @type {NodeJS.ErrnoException} */ err) => {
    if (err.code !== 'EADDRINUSE') fail(err.message);
    if (await isLocalHub(port)) {
      console.log(`LocalHub is already running at ${url}`);
      if (!flags['no-open']) openBrowser(url);
      process.exit(0);
    }
    fail(`port ${port} is in use by another program. Try --port <n> or "lochub kill ${port}".`);
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`LocalHub ${version} running at ${url}  (Ctrl+C to stop)`);
    if (!flags['no-open']) openBrowser(url);
  });

  // Stop every script LocalHub started before exiting, so no dev server is left behind.
  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.log('Stopping LocalHub and the scripts it started...');
    await server.shutdown().catch(() => {});
    process.exit(code);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop(0));
  process.on('uncaughtException', (err) => {
    console.error('[localhub] unexpected error:', err);
    stop(1);
  });
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        port: { type: 'string' },
        'no-open': { type: 'boolean' },
        json: { type: 'boolean' },
        ports: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (err) {
    fail(`${err.message}\n\n${HELP}`);
  }
  const { values: flags, positionals: [command, arg] } = parsed;
  if (flags.help) return console.log(HELP);
  if (flags.version) return console.log(version);
  if (command === undefined) return cmdServe(flags);
  if (command === 'ports') return cmdPorts(flags);
  if (command === 'kill') return cmdKill(arg, flags);
  if (command === 'scan') return cmdScan(arg, flags);
  fail(`unknown command "${command}"\n\n${HELP}`);
}

main().catch((err) => fail(err.message));
