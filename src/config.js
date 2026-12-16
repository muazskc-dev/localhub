// Persistent settings: registered projects and port labels, stored as JSON in the
// OS config directory (override with LOCALHUB_CONFIG_DIR, used by the tests).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function configDir() {
  if (process.env.LOCALHUB_CONFIG_DIR) return process.env.LOCALHUB_CONFIG_DIR;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'localhub');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'localhub');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'localhub');
}

// Bumped when the file's shape changes; load() then migrates older files. A file without a
// version is version 1. Fields this version does not know (written by a newer LocalHub) are
// kept on save, so going back to an older version does not lose them.
const VERSION = 1;
const EMPTY = () => ({ version: VERSION, projects: [], labels: {} });

function load() {
  const file = path.join(configDir(), 'config.json');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number(data.version) > VERSION) console.error(`[localhub] ${file} was written by a newer LocalHub; unknown settings are kept`);
    return {
      ...data,
      version: Math.max(VERSION, Number(data.version) || 0),
      projects: Array.isArray(data.projects) ? data.projects.filter((p) => p && typeof p.id === 'string' && typeof p.path === 'string') : [],
      labels: data.labels && typeof data.labels === 'object' ? data.labels : {},
    };
  } catch (err) {
    if (err.code === 'ENOENT') return EMPTY();
    // The next save would overwrite the file, so keep a copy of it first.
    const backup = `${file}.unreadable-${Date.now()}`;
    try {
      fs.copyFileSync(file, backup);
    } catch { /* nothing to keep */ }
    console.error(`[localhub] ignoring unreadable config ${file} (${err.message}); a copy was saved as ${backup}`);
    return EMPTY();
  }
}

// Write to a temp file and rename, so a crash never leaves a half-written config.
function save(data) {
  const dir = configDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'config.json');
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export { load, save, configDir };
