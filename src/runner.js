// Runs project tasks (package.json scripts, Python/Go/Rust commands, the user's own commands),
// keeps their output, and stops their whole process tree. A task is a program and its
// arguments, never a shell string.

import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { killTree } from './system.js';
import { SCRIPT_NAME } from './projects.js';

const MAX_LINE = 4000;
const URL_PORT = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/;
const ANSI = /\x1b\[[0-9;]*m/g;

// "10%\r55%\r100%" -> "100%". keepLast: a \r as the last character is kept (more may follow).
function overwrite(text, keepLast = false) {
  const cr = text.lastIndexOf('\r', keepLast ? text.length - 2 : text.length - 1);
  return cr < 0 ? text : text.slice(cr + 1);
}

class Runner extends EventEmitter {
  constructor() {
    super();
    this.runs = new Map(); // key "projectId:script" -> run
    this.seq = 0;
    this.maxLines = 1000; // output lines kept per run (a LocalHub setting)
  }

  key(projectId, script) {
    return `${projectId}:${script}`;
  }

  // script: the task's name ("install" for installing); task: from projects.inspect. pm is used
  // for Node tasks. extra (validated by settings.splitArgs) goes after the task's own arguments;
  // env is added to LocalHub's own.
  start(project, script, task, { pm = 'npm', args: extra = [], env = {} } = {}) {
    if (!SCRIPT_NAME.test(script) || !task) throw new Error('Invalid script');
    const [program, ...args] = programFor(task, pm, extra);
    if (!PROGRAM.test(program) || !args.every((a) => SAFE_ARG.test(a))) throw new Error('Invalid command');
    const key = this.key(project.id, script);
    if (this.runs.get(key)?.status === 'running') throw new Error(`"${script}" is already running`);

    // Windows needs a shell to launch .cmd launchers (npm.cmd, poetry.cmd). Every part is checked
    // above (no spaces or shell metacharacters), so joining them into one command line is safe.
    const isWin = process.platform === 'win32';
    const child = spawn(isWin ? [program, ...args].join(' ') : program, isWin ? [] : args, {
      cwd: project.path,
      shell: isWin,
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const run = {
      key, id: ++this.seq, projectId: project.id, script, service: task.service ?? null, stopCommand: task.stop ?? null, pid: child.pid, status: 'running',
      cwd: project.path, startedAt: Date.now(), exitCode: null, lines: [], lineCount: 0, logPort: null, child,
    };
    this.runs.set(key, run);
    this.log(run, 'system', `$ ${[program, ...args].join(' ')}`);

    for (const [stream, name] of /** @type {const} */ ([[child.stdout, 'out'], [child.stderr, 'err']])) {
      let partial = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const parts = (partial + chunk).split(/\r?\n/);
        // A carriage return rewrites the line, as in a terminal (progress bars): only what comes
        // after the last one counts. A \r at the very end may be the first half of \r\n.
        partial = overwrite(parts.pop(), true);
        if (partial.length > 64 * 1024) partial = partial.slice(-MAX_LINE); // a line that never ends
        for (const line of parts) this.log(run, name, overwrite(line));
      });
      stream.on('end', () => partial.replace(/\r$/, '') && this.log(run, name, overwrite(partial.replace(/\r$/, ''))));
    }
    child.on('error', (err) => this.finish(run, null, err.message));
    child.on('exit', (code, signal) => this.finish(run, code, signal ? `stopped (${signal})` : null));
    this.emit('run', this.public(run));
    return this.public(run);
  }

  log(run, stream, text) {
    // n numbers the run's lines, so a client can join the saved lines and the live stream without gaps or repeats.
    const line = { run: run.id, key: run.key, n: ++run.lineCount, stream, text: text.slice(0, MAX_LINE), t: Date.now() };
    run.lines.push(line);
    if (run.lines.length > this.maxLines) run.lines.splice(0, run.lines.length - this.maxLines);
    if (!run.logPort) {
      const m = URL_PORT.exec(text.replace(ANSI, ''));
      if (m) run.logPort = Number(m[1]);
    }
    this.emit('log', line);
  }

  finish(run, code, note) {
    if (run.status !== 'running') return;
    run.status = 'exited';
    run.exitCode = code;
    run.child = null;
    this.log(run, 'system', run.stopped ? 'Stopped by LocalHub' : note ? `Process ${note}` : `Process exited with code ${code}`);
    this.emit('run', this.public(run));
  }

  async stop(projectId, script) {
    const run = this.runs.get(this.key(projectId, script));
    if (!run || run.status !== 'running') throw new Error(`"${script}" is not running`);
    run.stopped = true; // a forced stop exits with code 1; it is not a failure
    await killTree(run.pid);
    await stopCommand(run);
  }

  async stopAll() {
    const running = [...this.runs.values()].filter((r) => r.status === 'running');
    await Promise.allSettled(running.map(async (r) => {
      await killTree(r.pid);
      await stopCommand(r);
    }));
  }

  forProject(projectId) {
    return [...this.runs.values()].filter((r) => r.projectId === projectId).map((r) => this.public(r));
  }

  running() {
    return [...this.runs.values()].filter((r) => r.status === 'running');
  }

  lines(projectId, script) {
    return this.runs.get(this.key(projectId, script))?.lines ?? [];
  }

  remove(projectId) {
    for (const [k, r] of this.runs) if (r.projectId === projectId && r.status !== 'running') this.runs.delete(k);
  }

  public(run) {
    const { child, lines, stopCommand: _stop, ...rest } = run;
    return rest;
  }
}

// Some tasks need one more command once their process is gone: `docker compose up` leaves its
// container running when the CLI is killed, so `docker compose stop <service>` follows.
function stopCommand(run) {
  const c = run.stopCommand;
  if (!c) return Promise.resolve();
  return new Promise((resolve) => {
    execFile(c.program, c.args, { cwd: run.cwd, timeout: 60000, windowsHide: true }, () => resolve(undefined));
  });
}

const PROGRAM = /^[A-Za-z0-9_.:/\\@+-]{1,300}$/;
const SAFE_ARG = /^[A-Za-z0-9_=.:/\\@,+-]{1,500}$/;

// The command line of a task: Node scripts through the package manager, others as they are.
export function programFor(task, pm, extra = []) {
  if (task.kind === 'node') {
    if (!/^(npm|pnpm|yarn|bun)$/.test(pm)) throw new Error('Invalid package manager');
    return [pm, ...commandFor(pm, task.script, extra)];
  }
  return [task.program, ...task.args, ...extra];
}

// npm needs `--` before arguments meant for the script; pnpm, yarn and bun pass them on.
export function commandFor(pm, script, args = []) {
  if (script === 'install') return ['install'];
  return pm === 'npm' && args.length ? ['run', script, '--', ...args] : ['run', script, ...args];
}

export { Runner };
