// Project adapters for Python, Go and Rust: each reads a few files of a folder and returns the
// tasks the project is run with, using the tool the project already uses (uv, poetry, go,
// cargo). Nothing is installed or configured here; Node projects are read in projects.js.
//
// detect(dir) -> null | { kind, name, framework, tasks: { [name]: Task }, main, install, needsInstall }
// Task = { kind, program, args, display }: a program and its arguments, never a shell string.

import fs from 'node:fs';
import path from 'node:path';

const IS_WIN = process.platform === 'win32';
const exists = (dir, f) => fs.existsSync(path.join(dir, f));
const read = (dir, f) => {
  try {
    return fs.readFileSync(path.join(dir, f), 'utf8');
  } catch {
    return '';
  }
};
// Every generated argument is checked like a user's: no spaces or characters a shell reads.
const SAFE = /^[A-Za-z0-9_=.:/\\@,+-]+$/;
const task = (kind, program, args) => (args.every((a) => SAFE.test(a)) ? { kind, program, args, display: [program, ...args].join(' ') } : null);
const firstMatch = (text, re) => re.exec(text)?.[1] ?? null;

// ---------- Python ----------

// The interpreter to run modules with: the project's own tool or virtualenv, else the system one.
// Windows runs through a shell, so the virtualenv path stays relative (no spaces from the user folder).
function pythonLauncher(dir) {
  if (exists(dir, 'uv.lock')) return ['uv', 'run', 'python'];
  if (exists(dir, 'poetry.lock')) return ['poetry', 'run', 'python'];
  if (IS_WIN && exists(dir, '.venv/Scripts/python.exe')) return ['.venv\\Scripts\\python.exe'];
  if (!IS_WIN && exists(dir, '.venv/bin/python')) return [path.join(dir, '.venv/bin/python')];
  return [IS_WIN ? 'python' : 'python3'];
}

// `app = FastAPI(...)` in the usual entry files -> "app.main:app".
function fastapiTarget(dir) {
  for (const f of ['main.py', 'app.py', 'server.py', 'app/main.py', 'src/main.py', 'api/main.py']) {
    const name = firstMatch(read(dir, f), /^(\w+)\s*(?::[^=]+)?=\s*FastAPI\(/m);
    if (name) return `${f.replace(/\.py$/, '').replace(/\//g, '.')}:${name}`;
  }
  return null;
}

function python(dir) {
  if (!['pyproject.toml', 'requirements.txt', 'manage.py'].some((f) => exists(dir, f))) return null;
  const pyproject = read(dir, 'pyproject.toml');
  const deps = `${pyproject}\n${read(dir, 'requirements.txt')}`.toLowerCase();
  const has = (pkg) => new RegExp(`(^|["'\\s,\\[])${pkg}([\\s<>=~!\\[;,"']|$)`, 'm').test(deps);
  const py = pythonLauncher(dir);
  const mod = (...args) => task('python', py[0], [...py.slice(1), ...args]);
  const tasks = {};
  let framework = null;
  let main = null;
  if (exists(dir, 'manage.py')) {
    framework = 'Django';
    tasks.runserver = mod('manage.py', 'runserver');
    tasks.migrate = mod('manage.py', 'migrate');
    main = 'runserver';
  } else if (has('fastapi')) {
    framework = 'FastAPI';
    const target = fastapiTarget(dir);
    if (target) {
      tasks.dev = mod('-m', 'uvicorn', target, '--reload');
      main = 'dev';
    }
  } else if (has('flask')) {
    framework = 'Flask';
    tasks.dev = mod('-m', 'flask', 'run', '--debug');
    main = 'dev';
  }
  if (has('pytest') || exists(dir, 'tests')) tasks.test = mod('-m', 'pytest');
  const venv = exists(dir, '.venv');
  const install = exists(dir, 'uv.lock') ? task('python', 'uv', ['sync'])
    : exists(dir, 'poetry.lock') ? task('python', 'poetry', ['install'])
    : exists(dir, 'requirements.txt') ? mod('-m', 'pip', 'install', '-r', 'requirements.txt')
    : null;
  return {
    kind: 'python',
    name: firstMatch(pyproject, /^\s*name\s*=\s*["']([^"']+)["']/m) ?? path.basename(dir),
    framework,
    tasks: Object.fromEntries(Object.entries(tasks).filter(([, t]) => t)),
    main: main && tasks[main] ? main : null,
    install,
    needsInstall: (exists(dir, 'uv.lock') || exists(dir, 'poetry.lock')) && !venv ? 'virtual environment is missing' : null,
  };
}

// ---------- Go ----------

const GO_FRAMEWORKS = [['github.com/gin-gonic/gin', 'Gin'], ['github.com/labstack/echo', 'Echo'], ['github.com/gofiber/fiber', 'Fiber'], ['github.com/go-chi/chi', 'chi']];

function goMainHere(dir) {
  try {
    return fs.readdirSync(dir).some((f) => f.endsWith('.go') && !f.endsWith('_test.go') && /^package main\b/m.test(read(dir, f)));
  } catch {
    return false;
  }
}

function go(dir) {
  const mod = read(dir, 'go.mod');
  if (!mod) return null;
  const module = firstMatch(mod, /^module\s+(\S+)/m);
  const tasks = {};
  let main = null;
  if (goMainHere(dir)) {
    tasks.run = task('go', 'go', ['run', '.']);
    main = 'run';
  }
  // cmd/<name>/main.go: one run task per command.
  let cmds = [];
  try {
    cmds = fs.readdirSync(path.join(dir, 'cmd'), { withFileTypes: true }).filter((e) => e.isDirectory() && goMainHere(path.join(dir, 'cmd', e.name))).map((e) => e.name);
  } catch {}
  for (const c of cmds.slice(0, 20)) {
    const t = task('go', 'go', ['run', `./cmd/${c}`]);
    if (!t) continue;
    tasks[`run:${c}`] = t;
    main ??= `run:${c}`;
  }
  tasks.test = task('go', 'go', ['test', './...']);
  tasks.build = task('go', 'go', ['build', './...']);
  return {
    kind: 'go',
    name: module ? module.split('/').pop() : path.basename(dir),
    framework: GO_FRAMEWORKS.find(([m]) => mod.includes(m))?.[1] ?? null,
    tasks: Object.fromEntries(Object.entries(tasks).filter(([, t]) => t)),
    main,
    install: task('go', 'go', ['mod', 'download']),
    needsInstall: null,
  };
}

// ---------- Rust ----------

const RUST_FRAMEWORKS = [['axum', 'Axum'], ['actix-web', 'Actix'], ['rocket', 'Rocket'], ['leptos', 'Leptos'], ['tauri', 'Tauri']];

function rust(dir) {
  const cargo = read(dir, 'Cargo.toml');
  if (!cargo) return null;
  const pkg = /^\[package\]([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(cargo)?.[1] ?? '';
  const tasks = {};
  let main = null;
  const bins = [...cargo.matchAll(/^\[\[bin\]\][^[]*?^\s*name\s*=\s*"([^"]+)"/gm)].map((m) => m[1]);
  if (pkg && (exists(dir, 'src/main.rs') || bins.length)) {
    tasks.run = task('rust', 'cargo', ['run']);
    main = 'run';
  }
  for (const b of bins.slice(0, 20)) {
    const t = task('rust', 'cargo', ['run', '--bin', b]);
    if (t) tasks[`run:${b}`] = t;
  }
  tasks.test = task('rust', 'cargo', ['test']);
  tasks.build = task('rust', 'cargo', ['build']);
  const deps = cargo.toLowerCase();
  return {
    kind: 'rust',
    name: firstMatch(pkg, /^\s*name\s*=\s*"([^"]+)"/m) ?? path.basename(dir),
    framework: RUST_FRAMEWORKS.find(([d]) => new RegExp(`^\\s*${d}\\s*=`, 'm').test(deps))?.[1] ?? null,
    tasks: Object.fromEntries(Object.entries(tasks).filter(([, t]) => t)),
    main,
    install: task('rust', 'cargo', ['fetch']),
    needsInstall: null,
  };
}

const ADAPTERS = [python, go, rust];

// Files that make a folder a project, for scanning and for finding a project from a path.
const MARKERS = ['package.json', 'pyproject.toml', 'requirements.txt', 'manage.py', 'go.mod', 'Cargo.toml'];

function detectAll(dir) {
  return ADAPTERS.map((a) => a(dir)).filter(Boolean);
}

// A user's own command ("air -c .air.toml"), already validated by settings.
function customTask(line) {
  const [program, ...args] = line.split(/\s+/).filter(Boolean);
  return { kind: 'custom', program, args, display: line };
}

export { detectAll, customTask, MARKERS, pythonLauncher, fastapiTarget };
