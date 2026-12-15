'use strict';
// Persistent settings: registered projects and port labels, stored as JSON in the
// OS config directory (override with LOCALHUB_CONFIG_DIR, used by the tests).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function configDir() {
  if (process.env.LOCALHUB_CONFIG_DIR) return process.env.LOCALHUB_CONFIG_DIR;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'localhub');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'localhub');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'localhub');
}

const EMPTY = () => ({ projects: [], labels: {} });

function load() {
  const file = path.join(configDir(), 'config.json');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      projects: Array.isArray(data.projects) ? data.projects.filter((p) => p && typeof p.id === 'string' && typeof p.path === 'string') : [],
      labels: data.labels && typeof data.labels === 'object' ? data.labels : {},
    };
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`[localhub] ignoring unreadable config ${file}: ${err.message}`);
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

module.exports = { load, save, configDir };
