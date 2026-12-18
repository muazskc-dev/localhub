// Updates: version checks against a stand-in for npm, installs with a stand-in package manager.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-updates-'));
process.env.LOCALHUB_CONFIG_DIR = path.join(TMP, 'config');
const { compareVersions, createUpdater, installMethod, localChangelog, parseChangelog, updateCommand } = await import('../src/updates.js');

let registry;
let base;
let latest = '9.0.0';
test.before(async () => {
  registry = http.createServer((req, res) => {
    if (req.url === '/lochub/latest') return res.end(JSON.stringify({ version: latest }));
    if (req.url.startsWith('/notes/')) return res.end(`# Changelog\n\n## [${latest}] - 2027-01-01\n\n### Added\n\n- **Bigger** thing\n\n## [0.0.1] - 2026-01-01\n\n### Added\n\n- old\n`);
    res.writeHead(404).end();
  });
  await new Promise((r) => registry.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${registry.address().port}`;
});
test.after(() => {
  registry.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

// A copy of LocalHub at `version`; the stand-in package manager "installs" by rewriting its package.json.
function fakeRoot(version) {
  const root = fs.mkdtempSync(path.join(TMP, 'root-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'lochub', version }));
  return root;
}
const installs = (root, to, code = 0) => async () => {
  if (code === 0 && to) fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'lochub', version: to }));
  return { code, output: code ? 'npm error EACCES permission denied' : 'added 1 package' };
};

test('versions compare by number, a pre-release before its release', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('0.8.1', '0.8.1'), 0);
  assert.equal(compareVersions('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(compareVersions('0.8.0', '0.8.1'), -1);
});

test('how LocalHub was installed decides the update command', () => {
  assert.equal(installMethod('C:/Users/a/AppData/Roaming/npm/node_modules/lochub'), 'npm');
  assert.equal(installMethod('/home/a/.local/share/pnpm/global/5/node_modules/lochub'), 'pnpm');
  assert.equal(installMethod('/home/a/.bun/install/global/node_modules/lochub'), 'bun');
  assert.equal(installMethod('C:/Users/a/AppData/Local/Yarn/Data/global/node_modules/lochub'), 'yarn');
  assert.equal(installMethod('C:/Users/a/AppData/Local/npm-cache/_npx/1f2e/node_modules/lochub'), 'npx');
  const checkout = fs.mkdtempSync(path.join(TMP, 'git-'));
  fs.mkdirSync(path.join(checkout, '.git'));
  assert.equal(installMethod(checkout), 'git');
  assert.equal(updateCommand('npm'), 'npm install -g lochub@latest');
  assert.equal(updateCommand('npx'), null);
});

test('release notes: every version of CHANGELOG.md, newest first, with sections and items', () => {
  const releases = localChangelog();
  assert.ok(releases.length >= 9);
  assert.equal(releases.at(-1).version, '0.1.0', 'the first version is there');
  assert.ok(releases.every((r, i) => i === 0 || compareVersions(releases[i - 1].version, r.version) > 0), 'newest first');
  assert.ok(!releases.some((r) => r.version === 'Unreleased'));
  const parsed = parseChangelog('## [Unreleased]\n\n- x\n\n## [1.2.0] - 2027-02-03\n\n### Fixed\n\n- A long line\n  that continues.\n  - a sub item\n- Next\n');
  assert.deepEqual(parsed, [{ version: '1.2.0', date: '2027-02-03', sections: [{ title: 'Fixed', items: [{ text: 'A long line that continues.', level: 0 }, { text: 'a sub item', level: 1 }, { text: 'Next', level: 0 }] }] }]);
});

test('the updater finds a newer version, reads its notes and installs it', async () => {
  const root = fakeRoot('0.8.1');
  const seen = [];
  const u = createUpdater({ version: '0.8.1', root, registry: `${base}/lochub/latest`, notesUrl: (v) => `${base}/notes/${v}`, method: 'npm', install: installs(root, '9.0.0'), onChange: (s) => seen.push(s) });
  const st = await u.check();
  assert.equal(st.available, true);
  assert.equal(st.latest, '9.0.0');
  assert.deepEqual(st.notes.map((r) => r.version), ['9.0.0'], 'only versions newer than this one');
  assert.equal(await u.installLatest(), '9.0.0');
  assert.equal(u.status().installed, '9.0.0');
  assert.equal(u.status().available, false, 'nothing newer than what is installed');
  assert.ok(seen.some((s) => s.installing));
});

test('a failed or ineffective install is reported; npx and git get instructions', async () => {
  const root = fakeRoot('0.8.1');
  const opts = { version: '0.8.1', root, registry: `${base}/lochub/latest`, notesUrl: () => null, method: 'npm' };
  await assert.rejects(createUpdater({ ...opts, install: installs(root, null, 1) }).installLatest(), /npm install -g lochub@latest failed \(exit 1\): npm error EACCES/);
  await assert.rejects(createUpdater({ ...opts, install: installs(root, null) }).installLatest(), /finished, but this LocalHub .* is still 0\.8\.1/);
  const npx = createUpdater({ ...opts, method: 'npx' });
  await assert.rejects(npx.installLatest(), /npx lochub@latest/);
  assert.match(npx.status().manual, /npx lochub@latest/);
  const bad = createUpdater({ ...opts, registry: `${base}/missing` });
  assert.match((await bad.check()).error, /Could not check for updates: npm answered 404/);
});

test('server: checks, installs by itself when automatic updates are on, and restarts on request', async () => {
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  const { createServer } = await import('../src/server.js');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const root = fakeRoot('0.8.1');
  let restarted = null;
  latest = '9.0.0';
  const server = createServer({
    port, version: '0.8.1', onRestart: (resume) => { restarted = resume; },
    updates: { root, registry: `${base}/lochub/latest`, notesUrl: () => null, method: 'npm', install: installs(root, '9.0.0'), firstCheckMs: 600000 },
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  try {
    const token = /content="([0-9a-f]{64})"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())[1];
    const call = async (method, p, body) => {
      const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, body: body && JSON.stringify(body), headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token } });
      return { status: res.status, ...(await res.json()) };
    };
    let st = await call('GET', '/api/updates');
    assert.equal(st.current, '0.8.1');
    assert.equal(st.autoUpdate, true, 'on by default');
    assert.equal(st.canRestart, true);
    assert.ok(st.releases.length >= 9, 'release notes of every version');

    await call('POST', '/api/settings', { autoUpdate: false });
    st = await call('POST', '/api/updates/check');
    assert.equal(st.available, true);
    assert.equal(st.installed, null, 'automatic updates off: only told, not installed');

    await call('POST', '/api/settings', { autoUpdate: true });
    st = await call('POST', '/api/updates/check');
    assert.equal(st.installed, '9.0.0', 'automatic updates on: installed in the background');

    assert.equal((await call('POST', '/api/updates/restart')).ok, true);
    for (let i = 0; i < 50 && !restarted; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(restarted, [], 'no scripts were running');
  } finally {
    await server.shutdown().catch(() => {});
  }
});

test('server: without an owner to restart, or without checks, says so', async () => {
  const { createServer } = await import('../src/server.js');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = createServer({ port, version: '0.8.1' });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  try {
    const token = /content="([0-9a-f]{64})"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())[1];
    const headers = { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token };
    const st = await (await fetch(`http://127.0.0.1:${port}/api/updates`, { headers })).json();
    assert.equal(st.checks, false);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/updates/check`, { method: 'POST', headers, body: '{}' })).status, 409);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/updates/restart`, { method: 'POST', headers, body: '{}' })).status, 409);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/updates/install`, { method: 'POST', headers: { ...headers, 'x-localhub-token': 'x' }, body: '{}' })).status, 403);
  } finally {
    await server.shutdown();
  }
});
