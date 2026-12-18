#!/usr/bin/env node

import { parseArgs } from 'node:util';
import readline from 'node:readline/promises';
import { readFileSync } from 'node:fs';
import * as system from '../src/system.js';
import { annotate } from '../src/insights.js';
import { scanNetwork, localNetworks } from '../src/net.js';
import * as config from '../src/config.js';
import { createServer } from '../src/server.js';
import { relaunch } from '../src/updates.js';
import { isLocalHub, oldHubMessage, otherVersion } from '../src/tui/client.js';
import { formatBytes, formatUptime, spinner, bar } from '../src/tui/term.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const DEFAULT_PORT = 7709;

const HELP = `LocalHub ${version} - run and manage your local dev projects and ports from one panel

Usage (localhub works as an alias of lochub):
  lochub [--port <n>]               Open the terminal UI and the web panel (http://127.0.0.1:${DEFAULT_PORT})
  lochub --web [--no-open]          Start only the web panel (also used when not in a terminal)
  lochub run [<script>] [--force]   Run a script of the project in this folder (default: dev, start,
                                    serve or preview) through LocalHub; Ctrl+C stops it
  lochub ports [--json]             List listening TCP ports and their processes
  lochub kill <port> [--yes]        Stop the process tree listening on <port>
  lochub scan [<cidr>] [--ports a,b] Find open dev ports on your local network (private ranges only)
  lochub mcp [--port <n>]           MCP server on stdio, for coding agents (Claude Code, Codex, Cursor...)
  lochub share [<project|port>]     Share a running dev server through Cloudflare Tunnel (until Ctrl+C)
      [--password [text]] [--expires 15m|1h|8h|1d|never] [--view-only] [--domain host]
      (downloads cloudflared first when it is missing, after asking; --yes skips the question)
  lochub shares [--json]            List what is shared;  lochub unshare <id|all> stops it
  lochub tunnel [token|forget]      Own-domain tunnel: status, save the token (stdin), remove it
  lochub project [<name|path>]      Show a project's settings; --set key=value changes one (repeatable)
  lochub settings                   Show LocalHub's settings; --set key=value changes one
  lochub port <n>                   Show a port's settings; --pin --unpin --protect --unprotect
      [--note text] [--health /path] [--label text]   (--note= with no text removes it)
  lochub update                     Install the newest LocalHub (LocalHub also updates itself; see Settings)
  lochub trust                      Make https://<name>.localhost trusted (adds a local certificate authority)
  lochub untrust                    Remove that certificate authority again

Options:
  --lang <code>  Terminal UI language: en, tr, zh-CN, ja, es, fr, ru, pt-BR (L switches it)
  --port <n>     Panel port (default ${DEFAULT_PORT}); ports/kill use a running panel's data
  --web          Skip the terminal UI and open the web panel
  --no-open      Do not open the browser (with --web)
  --json         Machine-readable output
  --ports        Comma-separated ports for scan (default: common dev ports)
  --force        run: stop whatever holds the project's port without asking
  -y, --yes      Do not ask for confirmation
  -h, --help     Show this help
  -v, --version  Show the version`;

function fail(message) {
  console.error(`localhub: ${message}`);
  process.exit(1);
}

function printTable(rows) {
  const cols = ['PORT', 'PID', 'PROCESS', 'SOURCE', 'PROJECT', 'UPTIME', 'MEMORY', 'ADDRESS'];
  const data = rows.map((p) => [
    String(p.port), String(p.pid ?? '-'), p.name ?? '-', p.source + (p.stale ? ' (stale)' : ''), p.label || p.project?.name || (p.container ? `container ${p.container.name}` : '-'),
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
  const raw = await system.listPorts(snap);
  const containers = raw.some((p) => system.isDockerProcess(p.name)) ? await system.readContainers() : [];
  return annotate(raw, { procs: snap.procs, runs: [], projects, labels, containers });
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

  // A Docker-published port is freed by stopping its container, not Docker's port proxy.
  const container = owners.find((o) => o.container)?.container;
  for (const o of owners) {
    console.log(`Port ${port}: PID ${o.pid ?? '?'} ${o.name ?? ''} [${o.source}]${o.project ? ` project: ${o.project.name}` : ''}${o.cmd ? `\n  ${o.cmd}` : ''}`);
    if (o.protected && !container) fail(`refusing to stop PID ${o.pid}: ${o.protected}`);
  }
  if (container) console.log(`Container: ${container.name} (${container.image})`);
  if (!flags.yes) {
    if (!process.stdin.isTTY) fail('confirmation needed: run in a terminal or pass --yes');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const what = container ? `container ${container.name}` : `${owners.length > 1 ? 'these processes' : 'this process'} and its children`;
    const answer = await rl.question(`Stop ${what}? [y/N] `);
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('Cancelled.');
  }
  if (container) {
    await system.stopContainer(container.id);
    return console.log(`Stopped container ${container.name}.`);
  }
  for (const o of owners) {
    const r = await system.killTree(o.pid);
    console.log(`Stopped PID ${o.pid}${r.tree.length > 1 ? ` and ${r.tree.length - 1} child process(es)` : ''}${r.forced ? ' (forced)' : ''}.`);
  }
}

async function cmdScan(cidr, flags) {
  const ports = flags.ports ? flags.ports.split(',').map((p) => Number(p.trim())) : undefined;
  const target = cidr || localNetworks()[0]?.cidr;
  // Live progress on a terminal: spinner, bar and open-port count on one rewritten line.
  const live = !flags.json && process.stderr.isTTY;
  let progress = null;
  const started = Date.now();
  const paintLine = () => {
    const fraction = progress ? progress.done / progress.total : null;
    const tail = progress ? `${Math.round(fraction * 100)}%  ${progress.found} open` : '';
    process.stderr.write(`\r${spinner(Date.now() - started)} Scanning ${target || 'local network'}  ${bar(fraction, 30, Date.now())}  ${tail}\x1b[K`);
  };
  const timer = live ? setInterval(paintLine, 80) : null;
  if (!flags.json && !live) console.log(`Scanning ${target || 'local network'} ...`);
  const result = await scanNetwork({ cidr, ports, onProgress: (p) => { progress = p; } }).finally(() => {
    if (timer) {
      clearInterval(timer);
      process.stderr.write('\r\x1b[K');
    }
  });
  if (flags.json) return console.log(JSON.stringify(result, null, 2));
  if (result.hosts.length === 0) return console.log(`No open ports found (${result.ms} ms).`);
  for (const h of result.hosts) console.log(`${h.host.padEnd(16)} ${(h.hostname || '').padEnd(28)} ${h.ports.join(', ')}`);
  console.log(`${result.hosts.length} host(s), ${result.ms} ms`);
}

async function cmdTrust(command) {
  const certs = await import('../src/certs.js');
  const running = await isLocalHub(DEFAULT_PORT);
  if (command === 'untrust') {
    const { removed } = await certs.untrust();
    console.log(removed ? 'Removed the LocalHub certificate authority from your trust store and deleted its files.' : 'There is no LocalHub certificate authority to remove.');
    return;
  }
  console.log(`LocalHub creates a certificate authority for this computer and adds it to your trust store,
so https://<name>.localhost opens without warnings. It can only vouch for names under localhost
(a name constraint, so never for a real website), and its key stays in ${config.configDir()}.
Undo it any time with: lochub untrust\n`);
  if (process.platform === 'win32') console.log('Windows asks you to confirm; choose Yes.\n');
  if (process.platform === 'darwin') console.log('macOS asks for your password to change the keychain.\n');
  const result = await certs.trust();
  if (!result.installed) {
    console.log(`Created ${result.cert}. On Linux, add it to the trust stores with:\n\n${result.steps.map((s) => `  ${s}`).join('\n')}`);
    return;
  }
  console.log(`Done. ${running ? 'Restart LocalHub to serve HTTPS: addresses switch to https:// then.' : 'Addresses use https:// from the next start.'}`);
}

function cmdServe(flags) {
  const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be 1-65535');
  const url = `http://127.0.0.1:${port}/`;
  // After an update the new version takes over (in this terminal, or in the background).
  const server = createServer({ port, version, gateway: true, autoStart: true, updates: true, onRestart: (resume) => relaunch(['--web', '--no-open', '--port', String(port)], resume) });

  server.on('error', async (/** @type {NodeJS.ErrnoException} */ err) => {
    if (err.code !== 'EADDRINUSE') fail(err.message);
    if (await isLocalHub(port)) {
      const other = await otherVersion(port, version);
      console.log(other ? oldHubMessage(other, version, port) : `LocalHub is already running at ${url}`);
      if (!flags['no-open']) system.openUrl(url);
      process.exit(0);
    }
    fail(`port ${port} is in use by another program. Try --port <n> or "lochub kill ${port}".`);
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`LocalHub ${version} running at ${url}  (Ctrl+C to stop)`);
    if (!flags['no-open']) system.openUrl(url);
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

// A bare --password (no value) asks for a generated one.
const GENERATE = '\u0000generate';
const argv = process.argv.slice(2).map((a, i, all) => (a === '--password' && (i === all.length - 1 || all[i + 1].startsWith('-')) ? `--password=${GENERATE}` : a));

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        port: { type: 'string' },
        lang: { type: 'string' },
        'no-open': { type: 'boolean' },
        web: { type: 'boolean' },
        json: { type: 'boolean' },
        ports: { type: 'string' },
        yes: { type: 'boolean', short: 'y' },
        force: { type: 'boolean' },
        password: { type: 'string' },
        expires: { type: 'string' },
        'view-only': { type: 'boolean' },
        domain: { type: 'string' },
        set: { type: 'string', multiple: true },
        pin: { type: 'boolean' },
        unpin: { type: 'boolean' },
        protect: { type: 'boolean' },
        unprotect: { type: 'boolean' },
        note: { type: 'string' },
        health: { type: 'string' },
        label: { type: 'string' },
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
  if (command === undefined) {
    if (flags.web || !process.stdin.isTTY || !process.stdout.isTTY) return cmdServe(flags);
    const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be 1-65535');
    const { runTui } = await import('../src/tui/index.js');
    return runTui({ port, version, lang: flags.lang });
  }
  if (command === 'run') {
    const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be 1-65535');
    const { runCommand } = await import('../src/run.js');
    process.exit(await runCommand({ script: arg, port, version, force: flags.force, yes: flags.yes }));
  }
  if (command === 'ports') return cmdPorts(flags);
  if (command === 'kill') return cmdKill(arg, flags);
  if (command === 'scan') return cmdScan(arg, flags);
  if (command === 'trust' || command === 'untrust') return cmdTrust(command);
  if (['share', 'shares', 'unshare', 'tunnel'].includes(command)) {
    const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
    const cli = await import('../src/cli-share.js');
    if (command === 'shares') return cli.sharesCommand({ port, json: flags.json });
    if (command === 'unshare') return cli.unshareCommand({ port, id: arg });
    if (command === 'tunnel') return cli.tunnelCommand({ port, sub: arg });
    const password = flags.password === GENERATE ? true : flags.password;
    process.exit(await cli.shareCommand({ what: arg, port, version, password, expires: flags.expires, viewOnly: flags['view-only'], domain: flags.domain, yes: flags.yes }));
  }
  if (['project', 'settings', 'port'].includes(command)) {
    const port = flags.port === undefined ? DEFAULT_PORT : Number(flags.port);
    const cli = await import('../src/cli-settings.js');
    if (command === 'project') return cli.projectCommand({ port, what: arg, sets: flags.set, json: flags.json });
    if (command === 'settings') return cli.settingsCommand({ port, sets: flags.set, json: flags.json });
    return cli.portCommand({ port, target: arg, flags });
  }
  if (command === 'update') {
    const { updateCli } = await import('../src/updates.js');
    return updateCli({ version, port: flags.port === undefined ? DEFAULT_PORT : Number(flags.port), isRunning: isLocalHub });
  }
  if (command === 'mcp') {
    const { runMcp } = await import('../src/mcp.js');
    return runMcp({ port: flags.port === undefined ? DEFAULT_PORT : Number(flags.port), version });
  }
  fail(`unknown command "${command}"\n\n${HELP}`);
}

main().catch((err) => fail(err.message));
