// Updates: find a newer lochub on npm, install it with the package manager LocalHub was installed
// with, and read the release notes from CHANGELOG.md.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
const REGISTRY = 'https://registry.npmjs.org/lochub/latest';
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

/** a > b: 1, a < b: -1, equal: 0. A pre-release sorts before its release. */
export function compareVersions(a, b) {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) > Number(pb[i]) ? 1 : -1;
  return Number(!a.includes('-')) - Number(!b.includes('-'));
}

/** How this copy of LocalHub was installed, from where its files are. */
export function installMethod(root = ROOT) {
  const p = root.replaceAll('\\', '/').toLowerCase();
  if (p.includes('/_npx/')) return 'npx';
  if (fs.existsSync(path.join(root, '.git'))) return 'git';
  if (p.includes('/pnpm/') || p.includes('/.pnpm/')) return 'pnpm';
  if (p.includes('/.bun/')) return 'bun';
  if (p.includes('/yarn/')) return 'yarn';
  if (p.includes('/node_modules/lochub')) return 'npm';
  return 'unknown';
}

const COMMANDS = {
  npm: ['npm', ['install', '-g', 'lochub@latest']],
  pnpm: ['pnpm', ['add', '-g', 'lochub@latest']],
  yarn: ['yarn', ['global', 'add', 'lochub@latest']],
  bun: ['bun', ['add', '-g', 'lochub@latest']],
};
export const updateCommand = (method) => (COMMANDS[method] ? `${COMMANDS[method][0]} ${COMMANDS[method][1].join(' ')}` : null);

/**
 * Runs the package manager; resolves with its exit code and the end of its output.
 * @param {string} method
 * @param {(line: string) => void} [onLine]
 * @returns {Promise<{ code: number, output: string }>}
 */
export function runInstall(method, onLine = () => {}) {
  const [cmd, args] = COMMANDS[method];
  return new Promise((resolve) => {
    // The command and its arguments are fixed strings, so the shell (needed for npm.cmd on Windows) sees no user input.
    const child = spawn(cmd, args, { shell: process.platform === 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const take = (d) => {
      const text = d.toString();
      tail = (tail + text).slice(-2000);
      for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line.trim());
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (err) => resolve({ code: 1, output: err.message }));
    child.on('close', (code) => resolve({ code: code ?? 1, output: tail }));
  });
}

/** The version in this copy's package.json, read now (it changes when an update is installed). */
export const installedVersion = (root = ROOT) => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

// ---------- release notes ----------

/**
 * CHANGELOG.md -> [{ version, date, sections: [{ title, items: [{ text, level }] }] }], newest first.
 * "Unreleased" is left out.
 */
export function parseChangelog(md) {
  const releases = [];
  let release = null;
  let section = null;
  let item = null;
  for (const line of md.split(/\r?\n/)) {
    const head = /^## \[([^\]]+)\](?:\s*-\s*(\S+))?/.exec(line);
    if (head) {
      release = SEMVER.test(head[1]) ? { version: head[1], date: head[2] ?? null, sections: [] } : null;
      if (release) releases.push(release);
      section = item = null;
      continue;
    }
    if (!release) continue;
    const sub = /^### (.+)/.exec(line);
    if (sub) {
      section = { title: sub[1].trim(), items: [] };
      release.sections.push(section);
      item = null;
      continue;
    }
    const bullet = /^(\s*)- (.*)/.exec(line);
    if (bullet && section) {
      item = { text: bullet[2].trim(), level: bullet[1].length >= 2 ? 1 : 0 };
      section.items.push(item);
    } else if (item && /^\s+\S/.test(line)) item.text += ` ${line.trim()}`;
    else if (!line.trim()) item = null;
  }
  return releases;
}

/** This copy's release notes, read once. */
let localNotes = null;
export function localChangelog(root = ROOT) {
  localNotes ??= parseChangelog(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'));
  return localNotes;
}

// ---------- the updater a server keeps ----------

/**
 * @param {{ version: string, root?: string, registry?: string, notesUrl?: (v: string) => string | null, install?: typeof runInstall, method?: string, onChange?: (status: any) => void, onLine?: (line: string) => void, fetchFn?: typeof fetch }} o
 */
export function createUpdater({ version, root = ROOT, registry = process.env.LOCALHUB_REGISTRY || REGISTRY, notesUrl = githubNotesUrl(root), install = runInstall, method = installMethod(root), onChange = () => {}, onLine = () => {}, fetchFn = fetch }) {
  const status = { current: version, latest: null, checkedAt: null, method, command: updateCommand(method), installed: null, installing: false, error: null, notes: [] };
  let pending = null;
  const changed = () => onChange(view());
  const view = () => ({ ...status, available: !!status.latest && compareVersions(status.latest, status.installed ?? version) > 0, manual: status.command ? null : howToUpdate(method) });

  async function check() {
    try {
      const res = await fetchFn(registry, { headers: { accept: 'application/json', 'user-agent': 'localhub' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`npm answered ${res.status}`);
      const latest = String((await res.json()).version ?? '');
      if (!SEMVER.test(latest)) throw new Error('npm gave no version');
      status.latest = latest;
      status.checkedAt = Date.now();
      status.error = null;
      if (compareVersions(latest, version) > 0) status.notes = await notesFor(latest);
    } catch (err) {
      status.error = `Could not check for updates: ${err.message}`;
    }
    changed();
    return view();
  }

  // What changed between this version and `latest`, from the release tag's CHANGELOG.md.
  async function notesFor(latest) {
    const url = notesUrl(latest);
    if (!url) return [];
    try {
      const res = await fetchFn(url, { headers: { 'user-agent': 'localhub' }, signal: AbortSignal.timeout(15000) });
      return res.ok ? parseChangelog(await res.text()).filter((r) => compareVersions(r.version, version) > 0) : [];
    } catch {
      return [];
    }
  }

  /** Installs `latest`; the running LocalHub keeps its version until it restarts. */
  function installLatest() {
    if (!status.command) return Promise.reject(Object.assign(new Error(howToUpdate(method)), { manual: true }));
    pending ??= (async () => {
      status.installing = true;
      status.error = null;
      changed();
      try {
        const { code, output } = await install(method, onLine);
        const now = installedVersion(root);
        if (code !== 0) throw new Error(`${status.command} failed (exit ${code}): ${output.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`);
        if (compareVersions(now, version) <= 0) throw new Error(`${status.command} finished, but this LocalHub (${root}) is still ${now}`);
        status.installed = now;
        return now;
      } catch (err) {
        status.error = err.message;
        throw err;
      } finally {
        status.installing = false;
        pending = null;
        changed();
      }
    })();
    return pending;
  }

  return { check, installLatest, status: view };
}

export function howToUpdate(method) {
  if (method === 'npx') return 'Run npx lochub@latest to start the newest version.';
  if (method === 'git') return 'This LocalHub runs from a git checkout: run git pull in its folder.';
  return 'Update LocalHub with the package manager you installed it with, for example: npm install -g lochub@latest';
}

// https://raw.githubusercontent.com/<owner>/<repo>/v<version>/CHANGELOG.md, from package.json's repository.
function githubNotesUrl(root) {
  let repo = '';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '';
  } catch {}
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(repo);
  return (v) => (m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/v${v}/CHANGELOG.md` : null);
}

/**
 * Starts the new version in place of this process. In a terminal it takes over the terminal and
 * this process waits for it; in the background it runs detached. `resume` lists the scripts to
 * start again.
 */
export function relaunch(args, resume) {
  const env = { ...process.env, LOCALHUB_RESUME: JSON.stringify(resume) };
  const bin = path.join(ROOT, 'bin', 'localhub.js');
  if (process.stdout.isTTY) {
    const child = spawn(process.execPath, [bin, ...args], { stdio: 'inherit', env });
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.removeAllListeners(sig); // the old shutdown already ran
      process.on(sig, () => {}); // the child gets them from the terminal and handles them
    }
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }
  spawn(process.execPath, [bin, ...args], { detached: true, stdio: 'ignore', env, windowsHide: true }).unref();
  process.exit(0);
}

/** Checks are off in CI, with NO_UPDATE_NOTIFIER or LOCALHUB_NO_UPDATE set. */
export const checksAllowed = (env = process.env) => !env.CI && !env.NO_UPDATE_NOTIFIER && !env.LOCALHUB_NO_UPDATE;

/** `lochub update`: check npm and install the newest version with the right package manager. */
export async function updateCli({ version, port, isRunning }) {
  const updater = createUpdater({ version, onLine: (line) => console.log(`  ${line}`) });
  const st = await updater.check();
  if (st.error) throw new Error(st.error);
  if (!st.available) return void console.log(`LocalHub ${version} is the latest version.`);
  if (!st.command) return void console.log(`LocalHub ${st.latest} is available. ${st.manual}`);
  console.log(`Updating LocalHub ${version} -> ${st.latest} (${st.command})...`);
  const now = await updater.installLatest();
  console.log(`LocalHub ${now} is installed.`);
  if (await isRunning(port)) console.log(`A LocalHub is still running on port ${port}: choose Restart on its Updates page (or U in the terminal UI) to use ${now}.`);
}
