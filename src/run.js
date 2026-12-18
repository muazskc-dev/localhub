// `lochub run [task]`: runs a task of the project in the current folder (a package.json script,
// a Python, Go or Rust command, or the user's own), like `npm run`, but through LocalHub, so it also shows up in the web panel and the terminal UI.
// The project is registered on first use; a dev server already holding its port is found and
// can be stopped with one key.
import path from 'node:path';
import readline from 'node:readline/promises';
import { styleText } from 'node:util';
import { findProjectRoot, inspect, mainScript } from './projects.js';
import { connect, oldHubMessage, otherVersion, startOrAttach } from './tui/client.js';
import { fit, width } from './tui/term.js';

// The header of a run: a box with the project, where it runs and where the panel is.
function box(title, rows) {
  const st = (style, text) => styleText(style, text, { stream: process.stderr });
  const inner = Math.min(Math.max(...rows.map((r) => width(r)), width(title) + 2, 40), Math.max(40, (process.stderr.columns || 80) - 4));
  // A row wider than the box (a long folder path) is cut, so the right edge stays straight.
  const pad = (r) => (width(r) > inner ? fit(r, inner) : r + ' '.repeat(inner - width(r)));
  return [
    st('gray', '╭─ ') + st('bold', title) + st('gray', ` ${'─'.repeat(Math.max(0, inner - width(title) - 1))}╮`),
    ...rows.map((r) => `${st('gray', '│')} ${pad(r)} ${st('gray', '│')}`),
    st('gray', `╰${'─'.repeat(inner + 2)}╯`),
  ].join('\n');
}

const dim = (text) => styleText('gray', text, { stream: process.stderr });
const note = (text) => process.stderr.write(`${styleText('yellow', '▽', { stream: process.stderr })} ${text}\n`);

// [Y/n] when stopping is the likely answer (the process's terminal is gone), else [y/N].
async function confirm(question, likely) {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(`${question} ${likely ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase();
    return answer === '' ? likely : answer === 'y' || answer === 'yes';
  } finally {
    rl.close();
  }
}

// The task to run: the one named, else the preferred (the project's default), else the main one.
export function pickScript(scripts, name, preferred = null, main = null) {
  const list = Object.keys(scripts).join(', ') || 'none';
  if (name == null) {
    const pick = (preferred && Object.hasOwn(scripts, preferred) ? preferred : null) ?? (main && Object.hasOwn(scripts, main) ? main : mainScript(scripts));
    if (!pick) throw new Error(`no task to start on its own; name one: lochub run <task> (tasks: ${list})`);
    return pick;
  }
  if (name !== 'install' && !Object.hasOwn(scripts, name)) throw new Error(`no "${name}" task in this project (tasks: ${list})`);
  return name;
}

export async function runCommand({ script, port, version, force = false, yes = false, cwd = process.cwd() }) {
  const dir = findProjectRoot(cwd);
  if (!dir) throw new Error('no project in this folder or above (package.json, pyproject.toml, go.mod, Cargo.toml...)');

  const server = await startOrAttach(port, version);
  const other = server ? null : await otherVersion(port, version);
  if (other) note(styleText('yellow', oldHubMessage(other, version, port), { stream: process.stderr }));
  const client = await connect(port);
  const [project] = (await client.post('/api/projects', { path: dir })).projects;
  const view = (await client.get('/api/projects')).projects.find((p) => p.id === project.id) ?? project;
  const name = pickScript(view.scripts ?? inspect(dir).scripts, script, project.defaultScript, view.main ?? inspect(dir).main);
  const where = path.relative(process.cwd(), dir) || '.';
  const label = (k) => dim(k.padEnd(8));
  const tags = [view.framework, view.branch && `⎇ ${view.branch}`].filter(Boolean).map((x) => `  ${dim(x)}`).join('');
  process.stderr.write(`${box(`LocalHub ${version}`, [
    `${styleText('bold', `${view.name}  ${name}`, { stream: process.stderr })}${tags}`,
    `${label('folder')}${where === '.' ? dir : where}`,
    view.url && `${label('address')}${styleText('cyan', view.url, { stream: process.stderr })}`,
    `${label('panel')}${client.base}/`,
  ].filter(Boolean))}\n`);

  // Follow the run's output from the event stream. Lines are numbered per run, so lines missed
  // while reconnecting are fetched once and none is printed twice.
  const abort = new AbortController();
  let run = null;
  let last = 0;
  let busyPort = null;
  let done = (_end) => {};
  const print = (line) => {
    if (!run || line.run !== run.id || line.n <= last) return;
    last = line.n;
    if (line.stream === 'system') return process.stderr.write(`${dim(line.text)}\n`);
    (line.stream === 'err' ? process.stderr : process.stdout).write(`${line.text}\n`);
    busyPort ??= portInUse(line.text);
  };
  const runsOf = async () => (await client.get('/api/projects')).projects.find((p) => p.id === project.id)?.runs ?? [];
  const catchUp = async () => {
    if (!run) return;
    const { lines } = await client.get(`/api/logs?id=${encodeURIComponent(project.id)}&script=${encodeURIComponent(name)}`);
    lines.forEach(print);
    const now = (await runsOf()).find((r) => r.id === run.id);
    if (now && now.status !== 'running') done(now);
  };
  let opened;
  const open = new Promise((resolve) => { opened = resolve; });
  client.events((event, data) => {
    if (event === 'log') print(data);
    else if (event === 'run' && run && data.id === run.id && data.status !== 'running') catchUp().catch(() => done(data));
  }, abort.signal, () => { opened(); catchUp().catch(() => {}); });
  await open;

  // Asks before stopping what holds a port, unless --yes or --force was given.
  const mayStop = (owner, why) => {
    const orphan = owner.source === 'orphan';
    const who = owner.container ? `container ${owner.container.name}` : `${owner.name || 'another process'} (PID ${owner.pid}${orphan ? ', its terminal is gone' : ''})`;
    return force || yes || confirm(`Port ${owner.port} is used by ${who}. Stop it and ${why}?`, orphan);
  };

  // Starts the script, or follows it when it already runs (started from the panel, say).
  let following = false;
  const start = async () => {
    try {
      return (await client.post('/api/run', { id: project.id, script: name, force })).run;
    } catch (err) {
      const current = (await runsOf()).find((r) => r.script === name && r.status === 'running');
      if (current) {
        following = true;
        note(dim(`${name} is already running in LocalHub; following its output (Ctrl+C stops following)`));
        return current;
      }
      const conflict = err.body?.conflict;
      if (err.status !== 409 || !conflict) throw err;
      if (!(await mayStop(conflict, `start ${name}`))) throw new Error(`port ${conflict.port} is busy; free it with "lochub kill ${conflict.port}" or run with --force`);
      return (await client.post('/api/run', { id: project.id, script: name, force: true })).run;
    }
  };

  // Prints the project's address once its dev server listens.
  const announce = async (id) => {
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (run?.id !== id || stopping) return;
      const ports = (await client.get('/api/ports').catch(() => null))?.ports ?? [];
      const mine = ports.find((p) => p.run?.projectId === project.id && p.url);
      if (mine) return note(`→ ${styleText(['bold', 'cyan'], mine.url, { stream: process.stderr })}`);
    }
  };

  let stopping = false;
  process.on('SIGINT', () => {
    if (stopping || following || !run) return done(null);
    stopping = true;
    note(dim(`stopping ${name}…${server ? '' : ' (Ctrl+C again to leave it running in LocalHub)'}`));
    client.post('/api/stop', { id: project.id, script: name }).catch(() => done(null));
  });

  let end;
  for (let attempt = 0; ; attempt++) {
    const finished = new Promise((resolve) => { done = resolve; });
    run = null;
    last = 0;
    busyPort = null;
    run = await start();
    await catchUp();
    announce(run.id);
    end = await finished;
    // A script that died because its port is taken gets one more try once the port is free.
    if (attempt > 0 || following || stopping || !end || end.exitCode === 0 || !busyPort) break;
    const owner = (await client.get('/api/ports')).ports.find((p) => p.port === busyPort && p.source !== 'localhub');
    if (!owner) break;
    if (owner.protected) {
      note(`port ${busyPort} is held by ${owner.name} (PID ${owner.pid}), which LocalHub does not stop: ${owner.protected}`);
      break;
    }
    if (!(await mayStop(owner, `start ${name} again`))) {
      note(`port ${busyPort} is busy; free it with "lochub kill ${busyPort}" or run with --force`);
      break;
    }
    if (owner.container) await client.post('/api/docker/stop', { id: owner.container.id });
    else await client.post('/api/kill', { port: owner.port, pid: owner.pid });
    note(dim(`freed port ${busyPort}; starting ${name} again`));
  }

  run = null; // ends the address announcer's polling
  abort.abort();
  if (server) await server.shutdown().catch(() => {});
  // Like a shell: the script's own exit code, 130 when it was stopped with Ctrl+C.
  return end == null || end.stopped || stopping ? 130 : end.exitCode ?? 1;
}

// The port a "port in use" error names (Node, Vite, Rails and others), or null.
const BUSY = [/EADDRINUSE\b.*?:(\d{2,5})\b/, /address already in use.*?\bport (\d{2,5})\b/i, /\bport (\d{2,5}) is (?:already )?in use/i];
export function portInUse(text) {
  const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
  for (const re of BUSY) {
    const m = re.exec(plain);
    if (m) return Number(m[1]);
  }
  return null;
}
