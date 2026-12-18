// `lochub project`, `lochub settings` and `lochub port`: read and change settings from scripts.
// With a LocalHub running they go through its API; otherwise they edit config.json directly,
// with the same validation as the panel.
import path from 'node:path';
import * as config from './config.js';
import { connect, isLocalHub } from './tui/client.js';
import { findProjectRoot, inspect, samePath } from './projects.js';
import { DEFAULTS, applyPatch, globalSettings, portSettings, projectSettings } from './settings.js';
import { isAutostart, setAutostart } from './autostart.js';
import { assignHosts } from './names.js';

const NUMBERS = new Set(['port', 'staleHours', 'logLines']);
const LISTS = { scanPorts: Number, hiddenScripts: String, startTogether: String };

/** ["port=3000", "expose=true", "args.dev=--host", "commands.dev=air -c .air.toml", "envFile="] -> a settings patch (values still unvalidated). */
export function parseSets(list = []) {
  const patch = {};
  for (const item of list) {
    const eq = item.indexOf('=');
    if (eq < 1) throw new Error(`--set needs key=value, not "${item}"`);
    const key = item.slice(0, eq).trim();
    const raw = item.slice(eq + 1).trim();
    let value;
    if (raw === '' || raw === 'null' || raw === 'default') value = null;
    else if (raw === 'true' || raw === 'false') value = raw === 'true';
    else if (Object.hasOwn(LISTS, key)) value = raw.split(/[\s,]+/).filter(Boolean).map(LISTS[key]);
    else if (NUMBERS.has(key) && /^\d+$/.test(raw)) value = Number(raw);
    else value = raw;
    const group = /^(args|commands)\.(.+)$/.exec(key);
    if (group) patch[group[1]] = { ...patch[group[1]], [group[2]]: value == null ? '' : String(value) };
    else patch[key] = value;
  }
  return patch;
}

const print = (obj) => {
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) console.log(`${k.padEnd(16)} ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`);
};
const PROJECT_KEYS = ['name', 'path', 'url', 'kind', 'defaultScript', 'args', 'commands', 'pm', 'port', 'expose', 'nodeEnv', 'envFile', 'autoStart', 'restartOnCrash', 'openOnReady', 'notify', 'displayName', 'hiddenScripts', 'startTogether'];
// The API's project view names the chosen package manager pmOverride; config.json names it pm.
const pick = (p) => Object.fromEntries(PROJECT_KEYS.map((k) => [k, k === 'pm' && 'pmOverride' in p ? p.pmOverride : p[k]]).filter(([, v]) => v != null));

function findIn(list, what) {
  if (!what || what === '.') {
    const dir = findProjectRoot(process.cwd());
    return dir ? list.find((p) => samePath(p.path, dir)) : null;
  }
  const q = what.toLowerCase();
  return list.find((p) => p.id === what) ?? list.find((p) => (p.displayName || p.name || '').toLowerCase() === q || p.packageName?.toLowerCase() === q)
    ?? list.find((p) => samePath(p.path, path.resolve(what)));
}

export async function projectCommand({ port, what, sets, json }) {
  const patch = parseSets(sets);
  if (await isLocalHub(port)) {
    const client = await connect(port);
    const { projects } = await client.get('/api/projects');
    const p = findIn(projects, what);
    if (!p && !what && !sets?.length) return listProjects(projects, json); // not in a registered project: list them
    if (!p) throw new Error(`no project "${what ?? path.basename(process.cwd())}" in LocalHub`);
    const result = sets?.length ? (await client.post('/api/projects/settings', { id: p.id, ...patch })).project : p;
    return json ? console.log(JSON.stringify(pick(result), null, 2)) : print(pick(result));
  }
  const state = config.load();
  const p = findIn(state.projects.map((x) => ({ ...x, packageName: inspect(x.path).name })), what);
  if (!p && !what && !sets?.length) return listProjects(state.projects.map((x) => ({ ...x, name: x.displayName || x.name })), json);
  if (!p) throw new Error(`no project "${what ?? path.basename(process.cwd())}" in LocalHub`);
  const real = state.projects.find((x) => x.id === p.id);
  if (sets?.length) {
    applyPatch(real, projectSettings(patch));
    assignHosts(state.projects);
    config.save(state);
  }
  return json ? console.log(JSON.stringify(pick(real), null, 2)) : print(pick(real));
}

function listProjects(list, json) {
  if (json) return console.log(JSON.stringify(list.map(pick), null, 2));
  if (!list.length) return console.log('No projects yet: lochub run in a project folder adds it.');
  for (const p of list) console.log(`${(p.name || '').padEnd(24)} ${p.path}`);
}

export async function settingsCommand({ port, sets, json }) {
  const patch = parseSets(sets);
  let settings;
  if (await isLocalHub(port)) {
    const client = await connect(port);
    settings = sets?.length ? (await client.post('/api/settings', patch)).settings : (await client.get('/api/settings')).settings;
  } else {
    const valid = sets?.length ? globalSettings(patch) : {};
    if (valid.startAtLogin != null) setAutostart(valid.startAtLogin);
    delete valid.startAtLogin;
    const state = config.load();
    if (Object.keys(valid).length) {
      state.settings = applyPatch({ ...state.settings }, valid);
      config.save(state);
    }
    settings = { ...DEFAULTS, ...state.settings, startAtLogin: isAutostart() };
  }
  return json ? console.log(JSON.stringify(settings, null, 2)) : print(settings);
}

export async function portCommand({ port, target, flags }) {
  if (!/^\d+$/.test(target || '') || Number(target) < 1 || Number(target) > 65535) throw new Error('port needs a port number (1-65535)');
  const n = Number(target);
  const patch = {};
  if (flags.pin) patch.pinned = true;
  if (flags.unpin) patch.pinned = false;
  if (flags.protect) patch.protect = true;
  if (flags.unprotect) patch.protect = false;
  if (flags.note !== undefined) patch.note = flags.note || null;
  if (flags.health !== undefined) patch.healthPath = flags.health || null;
  const label = flags.label;
  let result;
  if (await isLocalHub(port)) {
    const client = await connect(port);
    result = Object.keys(patch).length || label !== undefined ? await client.post('/api/ports/settings', { port: n, ...patch, ...(label !== undefined && { label }) }) : null;
    if (!result) {
      const entry = (await client.get('/api/ports')).ports.find((x) => x.port === n);
      result = { portSettings: entry ? { pinned: entry.pinned, protect: entry.userProtected, note: entry.note, healthPath: entry.healthPath } : {}, label: entry?.label ?? null };
    }
  } else {
    const state = config.load();
    state.portSettings ??= {};
    const next = applyPatch({ ...state.portSettings[n] }, portSettings(patch));
    for (const [k, v] of Object.entries(next)) if (v === false) delete next[k];
    if (Object.keys(next).length) state.portSettings[n] = next;
    else delete state.portSettings[n];
    if (label !== undefined) {
      if (label) state.labels[n] = String(label).slice(0, 80);
      else delete state.labels[n];
    }
    config.save(state);
    result = { portSettings: state.portSettings[n] ?? {}, label: state.labels[n] ?? null };
  }
  print({ port: n, label: result.label ?? undefined, ...result.portSettings });
}
