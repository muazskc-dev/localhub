// Settings for projects, ports and LocalHub itself: validation of untrusted JSON from the
// panel, the environment a script runs with, and the defaults.
import fs from 'node:fs';
import path from 'node:path';
import { DEV_PORTS } from './net.js';
import { SCRIPT_NAME } from './projects.js';

export class SettingsError extends Error {}
const fail = (message) => {
  throw new SettingsError(message);
};

export const DEFAULTS = Object.freeze({ gatewayPorts: true, staleHours: 24, logLines: 1000, scanPorts: DEV_PORTS, startAtLogin: false, autoUpdate: true, editor: 'vscode', agentsReadOnly: false });

// Windows runs scripts through a shell, so arguments are limited to characters that mean
// nothing to it: no spaces inside one, no quotes, &, |, <, >, ^ or %.
const ARG = /^[A-Za-z0-9_=.:/@,+-]+$/;
export function splitArgs(text) {
  const parts = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length > 40) fail('At most 40 arguments');
  for (const p of parts) if (!ARG.test(p)) fail(`"${p}" has characters LocalHub does not pass on; use letters, digits and - _ = . : / @ , +`);
  return parts;
}

const bool = (v, key) => (typeof v === 'boolean' ? v : fail(`${key} must be true or false`));
const int = (v, key, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : fail(`${key} must be a whole number from ${min} to ${max}`));
const text = (v, key, max) => (typeof v === 'string' && v.length <= max ? v.trim() : fail(`${key} must be text of at most ${max} characters`));
const oneOf = (v, key, list) => (list.includes(v) ? v : fail(`${key} must be one of ${list.join(', ')}`));
const script = (v, key) => (typeof v === 'string' && SCRIPT_NAME.test(v) ? v : fail(`${key} must be a script name`));

// A path inside the project folder (no absolute paths, no "..").
function relativeFile(v, key) {
  const p = text(v, key, 200);
  // Absolute in either style is refused on every system, so a setting means the same everywhere.
  if (!p || path.win32.isAbsolute(p) || path.posix.isAbsolute(p) || p.split(/[\\/]/).includes('..')) fail(`${key} must be a file inside the project folder, such as .env.local`);
  return p;
}

const PROJECT = {
  defaultScript: (v) => script(v, 'defaultScript'),
  args: (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail('args must map script names to arguments');
    const out = {};
    for (const [k, a] of Object.entries(v)) out[script(k, 'args')] = splitArgs(text(a, `args.${k}`, 500)).join(' ');
    return out;
  },
  pm: (v) => oneOf(v, 'pm', ['npm', 'pnpm', 'yarn', 'bun']),
  port: (v) => int(v, 'port', 1, 65535),
  expose: (v) => bool(v, 'expose'),
  nodeEnv: (v) => oneOf(v, 'nodeEnv', ['development', 'production', 'test']),
  envFile: (v) => relativeFile(v, 'envFile'),
  autoStart: (v) => bool(v, 'autoStart'),
  restartOnCrash: (v) => bool(v, 'restartOnCrash'),
  openOnReady: (v) => bool(v, 'openOnReady'),
  notify: (v) => bool(v, 'notify'),
  displayName: (v) => text(v, 'displayName', 80) || null,
  // The user's own commands: a name and a command line ("air -c .air.toml"), checked like
  // arguments. An empty line removes the command.
  commands: (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 30) fail('commands must map up to 30 names to command lines');
    const out = {};
    for (const [k, line] of Object.entries(v)) {
      if (script(k, 'commands') === 'install') fail('"install" is kept for installing dependencies');
      out[k] = splitArgs(text(line, `commands.${k}`, 500)).join(' ');
    }
    return out;
  },
  // "Start together": tasks started one after another, each once the one before is ready.
  startTogether: (v) => (Array.isArray(v) && v.length <= 20 ? [...new Set(v.map((s) => script(s, 'startTogether')))] : fail('startTogether must list up to 20 task names')),
  hiddenScripts: (v) => (Array.isArray(v) && v.length <= 200 ? [...new Set(v.map((s) => script(s, 'hiddenScripts')))] : fail('hiddenScripts must be a list of script names')),
};

const PORT = {
  note: (v) => text(v, 'note', 500) || null,
  protect: (v) => bool(v, 'protect'),
  healthPath: (v) => {
    const p = text(v, 'healthPath', 200);
    return /^\/[^\s]*$/.test(p) ? p : fail('healthPath must start with / and have no spaces');
  },
  pinned: (v) => bool(v, 'pinned'),
};

const GLOBAL = {
  gatewayPorts: (v) => bool(v, 'gatewayPorts'),
  staleHours: (v) => int(v, 'staleHours', 1, 720),
  logLines: (v) => int(v, 'logLines', 100, 20000),
  scanPorts: (v) => (Array.isArray(v) && v.length >= 1 && v.length <= 64 ? [...new Set(v.map((p) => int(p, 'scanPorts', 1, 65535)))] : fail('scanPorts must list 1 to 64 ports')),
  startAtLogin: (v) => bool(v, 'startAtLogin'),
  autoUpdate: (v) => bool(v, 'autoUpdate'),
  editor: (v) => oneOf(v, 'editor', ['vscode', 'cursor', 'windsurf']),
  agentsReadOnly: (v) => bool(v, 'agentsReadOnly'),
};

// A patch: only the keys given; null means "back to the default" (the key is removed).
function validate(rules, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Settings must be an object');
  const out = {};
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(rules, key)) fail(`Unknown setting "${key}"`);
    out[key] = value === null ? null : rules[key](value);
  }
  return out;
}

export const projectSettings = (input) => validate(PROJECT, input);
export const portSettings = (input) => validate(PORT, input);
export const globalSettings = (input) => validate(GLOBAL, input);

/** Applies a patch to an object in place; null removes the key. */
export function applyPatch(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete target[k];
    else if (k === 'args' || k === 'commands') {
      target[k] = { ...target[k], ...v };
      for (const [s, a] of Object.entries(target[k])) if (!a) delete target[k][s];
      if (!Object.keys(target[k]).length) delete target[k];
    } else target[k] = v;
  }
  return target;
}

// ---------- environment ----------

/** Parses a .env file like dotenv: comments, `export`, quotes, `=` inside values. */
export function parseEnvFile(source) {
  const vars = {};
  for (const raw of String(source).split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'" || quote === '`') && value.lastIndexOf(quote) > 0) {
      value = value.slice(1, value.lastIndexOf(quote));
      if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\"/g, '"');
    } else value = value.replace(/\s+#.*$/, '');
    vars[key] = value;
  }
  return vars;
}

/** Env files in a project folder, for the settings form. */
export function envFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /^\.env(\.|$)/.test(e.name) && !/\.(example|sample|template)$/.test(e.name)).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

/** The variables a project's scripts get from its settings (on top of LocalHub's own environment). */
export function envFor(project) {
  const env = {};
  if (project.envFile) {
    const file = path.join(project.path, project.envFile);
    let source;
    try {
      source = fs.readFileSync(file, 'utf8');
    } catch {
      fail(`Cannot read the env file ${project.envFile}`);
    }
    Object.assign(env, parseEnvFile(source));
  }
  if (project.port) env.PORT = String(project.port);
  if (project.nodeEnv) env.NODE_ENV = project.nodeEnv;
  if (project.expose) {
    env.HOST = '0.0.0.0';
    env.HOSTNAME = '0.0.0.0';
  }
  return env;
}

/** The run arguments for a script: the saved ones, plus --host for Vite when exposed. */
export function argsFor(project, scriptName, command) {
  const args = splitArgs(project.args?.[scriptName]);
  if (project.expose && /\bvite\b/.test(command || '') && !args.some((a) => a === '--host' || a.startsWith('--host='))) args.push('--host');
  return args;
}
