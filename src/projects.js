// Reading projects from disk: package manager, scripts, install state, folder scanning.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

function inspect(dir) {
  const pkg = readPackage(dir);
  if (!pkg) return { exists: fs.existsSync(dir), name: path.basename(dir), pm: null, scripts: {}, needsInstall: null, framework: null, branch: gitBranch(dir) };
  const scripts = {};
  for (const [k, v] of Object.entries(pkg.scripts || {})) if (SCRIPT_NAME.test(k) && typeof v === 'string') scripts[k] = v;
  return {
    exists: true,
    name: typeof pkg.name === 'string' && pkg.name ? pkg.name : path.basename(dir),
    pm: packageManager(dir, pkg),
    scripts,
    needsInstall: installState(dir, pkg),
    framework: framework(pkg),
    branch: gitBranch(dir),
  };
}

// Never projects, and large: app data, caches, installed packages.
const SKIP_DIRS = new Set(['node_modules', 'AppData', 'Application Data', 'Local Settings', 'Library', 'vendor', 'target', 'dist', 'build']);

// Folders under `root` (root itself, children and grandchildren) that contain a package.json.
function scanRoot(root, limit = 300) {
  const found = [];
  const visit = (dir, depth) => {
    if (found.length >= limit) return;
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      found.push(dir);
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

// Nearest folder at or above `file` that has a package.json, ignoring anything inside node_modules.
const rootCache = new Map();
function findProjectRoot(file) {
  let dir = path.resolve(file);
  const nm = dir.split(/[\\/]/).indexOf('node_modules');
  if (nm > 0) dir = dir.split(/[\\/]/).slice(0, nm).join(path.sep) || path.sep;
  if (rootCache.has(dir)) return rootCache.get(dir);
  let cur = dir;
  let result = null;
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(cur, 'package.json'))) {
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

export { framework, gitBranch, inspect, scanRoot, normalizePath, findProjectRoot, readPackage, discover, samePath, mainScript, SCRIPT_NAME };
