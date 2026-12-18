// Reading projects from disk: package manager, scripts, install state, folder scanning.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MARKERS, customTask, detectAll } from './adapters.js';

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];
// Files each package manager writes inside node_modules on install.
const INSTALL_MARKERS = ['.package-lock.json', '.modules.yaml', '.yarn-integrity', '.yarn-state.yml'];
const SCRIPT_NAME = /^[\w:.@/+-]{1,100}$/; // also keeps script names safe for the Windows shell

function mtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function readPackage(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

// User input -> absolute path: trims quotes, expands ~.
function normalizePath(input) {
  let p = String(input || '').trim().replace(/^["']|["']$/g, '');
  if (!p) return null;
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = path.join(os.homedir(), p.slice(1));
  return path.resolve(p);
}

function packageManager(dir, pkg) {
  const declared = /^(npm|pnpm|yarn|bun)@/.exec(pkg?.packageManager || '');
  if (declared) return declared[1];
  for (const [file, pm] of LOCKFILES) if (fs.existsSync(path.join(dir, file))) return pm;
  return 'npm';
}

// Heuristic: install is needed when there are dependencies but no node_modules, or when the
// lockfile is newer than the package manager's own install marker in node_modules.
function installState(dir, pkg) {
  const deps = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  if (deps.length === 0) return null;
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) return 'node_modules is missing';
  const lock = Math.max(...LOCKFILES.map(([f]) => mtime(path.join(dir, f)) ?? 0));
  const installed = Math.max(...INSTALL_MARKERS.map((f) => mtime(path.join(nm, f)) ?? 0)) || mtime(nm);
  if (lock && installed && lock > installed + 1000) return 'lockfile changed since last install';
  return null;
}

// The framework a project uses, from its dependencies; the more specific ones first.
const FRAMEWORKS = [
  ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@sveltejs/kit', 'SvelteKit'], ['astro', 'Astro'], ['@remix-run/dev', 'Remix'],
  ['@react-router/dev', 'React Router'], ['gatsby', 'Gatsby'], ['@angular/core', 'Angular'], ['expo', 'Expo'], ['electron', 'Electron'],
  ['@nestjs/core', 'NestJS'], ['storybook', 'Storybook'], ['@storybook/react', 'Storybook'], ['react-scripts', 'Create React App'],
  ['vite', 'Vite'], ['fastify', 'Fastify'], ['hono', 'Hono'], ['koa', 'Koa'], ['express', 'Express'], ['webpack', 'webpack'],
];
function framework(pkg) {
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  return FRAMEWORKS.find(([dep]) => Object.hasOwn(deps, dep))?.[1] ?? null;
}

// The checked-out branch from .git/HEAD (a worktree's .git is a file pointing to its git folder),
// or the short commit when HEAD is detached. No git command is run.
function gitBranch(dir) {
  try {
    let gitDir = path.join(dir, '.git');
    if (fs.statSync(gitDir).isFile()) gitDir = path.resolve(dir, /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(gitDir, 'utf8'))[1].trim());
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? (/^[0-9a-f]{7,}$/.test(head) ? head.slice(0, 7) : null);
  } catch {
    return null;
  }
}

// The Node part of a project: package.json scripts, run through the package manager.
function node(dir) {
  const pkg = readPackage(dir);
  if (!pkg) return null;
  const pm = packageManager(dir, pkg);
  const tasks = {};
  for (const [k, v] of Object.entries(pkg.scripts || {})) if (SCRIPT_NAME.test(k) && typeof v === 'string') tasks[k] = { kind: 'node', script: k, display: v };
  return {
    kind: 'node',
    name: typeof pkg.name === 'string' && pkg.name ? pkg.name : path.basename(dir),
    pm,
    framework: framework(pkg),
    tasks,
    main: mainScript(tasks),
    install: { kind: 'node', script: 'install', display: `${pm} install` },
    needsInstall: installState(dir, pkg),
  };
}

// Everything a folder holds: Node, Python, Go and Rust parts merged into one list of tasks.
// A name taken by an earlier part gets its kind in front ("go:test"). `scripts` maps each task
// to the command shown for it.
function inspect(dir) {
  const parts = [node(dir), ...detectAll(dir)].filter(Boolean);
  const tasks = {};
  let main = null;
  for (const part of parts) {
    for (const [name, t] of Object.entries(part.tasks)) {
      const key = Object.hasOwn(tasks, name) ? `${part.kind}:${name}` : name;
      if (Object.hasOwn(tasks, key)) continue;
      tasks[key] = t;
      if (part.main === name) main ??= key;
    }
  }
  const first = parts[0];
  return {
    exists: fs.existsSync(dir),
    name: first?.name ?? path.basename(dir),
    kind: first?.kind ?? null,
    kinds: parts.map((p) => p.kind),
    pm: parts.find((p) => p.kind === 'node')?.pm ?? null,
    tasks,
    scripts: Object.fromEntries(Object.entries(tasks).map(([k, t]) => [k, t.display])),
    main,
    install: first?.install ?? null,
    needsInstall: parts.map((p) => p.needsInstall).find(Boolean) ?? null,
    framework: parts.map((p) => p.framework).find(Boolean) ?? null,
    // Compose services as task names, in start order; why they could not be read, if so.
    services: Object.keys(tasks).filter((k) => tasks[k].kind === 'compose'),
    composeError: parts.find((p) => p.kind === 'compose')?.composeError ?? null,
    branch: gitBranch(dir),
  };
}

// A project's own commands (settings) on top of what its files give; they win on a name clash.
function withCommands(info, commands) {
  if (!commands || !Object.keys(commands).length) return info;
  const tasks = { ...info.tasks };
  for (const [k, line] of Object.entries(commands)) tasks[k] = customTask(line);
  return {
    ...info,
    tasks,
    scripts: Object.fromEntries(Object.entries(tasks).map(([k, t]) => [k, t.display])),
    main: info.main ?? Object.keys(commands)[0],
  };
}

const isProject = (dir) => MARKERS.some((f) => fs.existsSync(path.join(dir, f)));

// Never projects, and large: app data, caches, installed packages.
const SKIP_DIRS = new Set(['node_modules', 'venv', '__pycache__', 'AppData', 'Application Data', 'Local Settings', 'Library', 'vendor', 'target', 'dist', 'build']);

// Workspace packages of a monorepo root that can be started on their own: npm/yarn/bun
// "workspaces", pnpm-workspace.yaml, go.work and Cargo [workspace] members. Patterns are a
// folder or a folder followed by /* (or /**, read as one level).
function workspacePackages(dir) {
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      return '';
    }
  };
  const pkg = readPackage(dir);
  const patterns = [
    ...(Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages ?? []),
    ...[...(/^packages:\s*\n((?:\s*-.*\n?)+)/m.exec(read('pnpm-workspace.yaml'))?.[1] ?? '').matchAll(/-\s*["']?([^"'\n#]+?)["']?\s*(?:#.*)?$/gm)].map((m) => m[1]),
    ...[...read('go.work').matchAll(/^\s*(?:use\s+)?(\.{1,2}\/[^\s)]*)/gm)].map((m) => m[1]),
    ...[...(/^\[workspace\][\s\S]*?members\s*=\s*\[([^\]]*)\]/m.exec(read('Cargo.toml'))?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]),
  ].filter((x) => typeof x === 'string' && !x.startsWith('!'));
  const found = [];
  for (const pattern of patterns.slice(0, 50)) {
    const clean = pattern.replace(/\/\*\*?$/, '');
    const base = path.resolve(dir, clean);
    if (path.relative(dir, base).startsWith('..')) continue;
    let dirs = [base];
    if (clean !== pattern) {
      try {
        dirs = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)).map((e) => path.join(base, e.name));
      } catch {
        dirs = [];
      }
    }
    for (const d of dirs) if (found.length < 100 && !found.includes(d) && d !== dir && isProject(d) && inspect(d).main) found.push(d);
  }
  return found;
}

// Folders under `root` (root itself, children and grandchildren) that hold a project, and the
// packages of the monorepos among them.
function scanRoot(root, limit = 300) {
  const found = [];
  const visit = (dir, depth) => {
    if (found.length >= limit) return;
    if (isProject(dir)) {
      found.push(dir);
      for (const w of workspacePackages(dir)) if (found.length < limit && !found.includes(w)) found.push(w);
      if (depth > 0) return; // do not descend into a project
    }
    if (depth >= 2) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)) visit(path.join(dir, e.name), depth + 1);
    }
  };
  visit(root, 0);
  return found;
}

// Nearest project folder at or above `file`, ignoring anything inside node_modules.
const rootCache = new Map();
function findProjectRoot(file) {
  let dir = path.resolve(file);
  const nm = dir.split(/[\\/]/).indexOf('node_modules');
  if (nm > 0) dir = dir.split(/[\\/]/).slice(0, nm).join(path.sep) || path.sep;
  if (rootCache.has(dir)) return rootCache.get(dir);
  let cur = dir;
  let result = null;
  for (let i = 0; i < 12; i++) {
    if (isProject(cur)) {
      result = cur;
      break;
    }
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  if (rootCache.size > 2000) rootCache.clear();
  rootCache.set(dir, result);
  return result;
}

// Where people keep their code, relative to the home folder; each is searched two levels deep.
// The home folder itself comes first, for projects kept right inside it.
const CODE_DIRS = ['', 'dev', 'Dev', 'code', 'Code', 'projects', 'Projects', 'repos', 'src', 'workspace', 'work', 'Developer', 'Sites', 'git', 'GitHub',
  'Desktop', 'Documents', 'Downloads', path.join('Documents', 'GitHub'), path.join('Documents', 'Projects'), path.join('source', 'repos')];

// Same folder? Links are followed (on macOS /var is /private/var, and a project can be reached
// through a symlink), and Windows and macOS compare without case.
const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
};
function samePath(a, b) {
  if (path.relative(a, b) === '') return true;
  const [ra, rb] = [real(a), real(b)];
  return path.relative(ra, rb) === '' || (process.platform !== 'linux' && ra.toLowerCase() === rb.toLowerCase());
}

// Projects in the usual code folders, for suggesting what to add. Skips `exclude` (paths).
function discover({ exclude = [], home = os.homedir(), limit = 100 } = {}) {
  const found = [];
  const seen = [...exclude];
  for (const dir of CODE_DIRS) {
    const root = path.join(home, dir);
    if (found.length >= limit || !fs.existsSync(root)) continue;
    for (const p of scanRoot(root, limit)) {
      if (found.length >= limit || seen.some((s) => samePath(s, p))) continue;
      seen.push(p);
      found.push({ path: p, name: inspect(p).name });
    }
  }
  return found;
}

// The script a project is usually started with.
const mainScript = (scripts) => ['dev', 'start', 'serve', 'preview'].find((s) => Object.hasOwn(scripts, s)) ?? null;

export { framework, gitBranch, inspect, withCommands, workspacePackages, scanRoot, normalizePath, findProjectRoot, readPackage, discover, samePath, mainScript, SCRIPT_NAME };
