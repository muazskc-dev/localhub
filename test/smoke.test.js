// End-to-end smoke test: starts LocalHub and throwaway fixture servers on random 127.0.0.1
// ports, then exercises listing, security checks and process-tree termination.
// Only processes started by this file are ever stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { isAlive, listPorts, snapshot, killTree } from '../src/system.js';
import { createServer, LOCALES } from '../src/server.js';

const ROOT = path.join(import.meta.dirname, '..');
const CLI = path.join(ROOT, 'bin', 'localhub.js');
const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'server.js');
const started = new Set();

// Throwaway config dir and a fixture project whose "dev" script starts the fixture server.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-smoke-'));
const CONFIG_DIR = path.join(TMP, 'config');
const APP_DIR = path.join(TMP, 'fixture-app');
fs.mkdirSync(APP_DIR);
fs.writeFileSync(path.join(APP_DIR, 'package.json'), JSON.stringify({ name: 'fixture-app', scripts: { dev: `node "${FIXTURE}" tree` } }));
process.env.LOCALHUB_CONFIG_DIR = CONFIG_DIR;
process.env.LOCALHUB_GATEWAY_PORTS = '0'; // never take port 80 on the test machine

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startFixture(mode, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [FIXTURE, ...(mode ? [mode] : [])], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } });
    started.add(child.pid);
    child.once('error', reject);
    child.stdout.once('data', (d) => {
      const info = JSON.parse(d);
      if (info.childPid) started.add(info.childPid);
      resolve(info);
    });
  });
}

// Raw request so the Host header can be forged.
function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function waitUntil(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function cli(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

let hubPort, hubPid, token, write, post;
let normal, stuck, tree;

test.before(async () => {
  [normal, stuck, tree] = await Promise.all([startFixture(), startFixture('hang'), startFixture('tree')]);
  hubPort = await freePort();
  const hub = spawn(process.execPath, [CLI, '--port', String(hubPort), '--no-open'], { stdio: 'ignore' });
  hubPid = hub.pid;
  started.add(hubPid);
  assert.ok(await waitUntil(async () => (await request(hubPort, { path: '/api/health' }).catch(() => ({}))).status === 200), 'LocalHub did not start');
  const page = await request(hubPort);
  token = /name="localhub-token" content="([0-9a-f]{64})"/.exec(page.body)[1];
  const origin = `http://127.0.0.1:${hubPort}`;
  post = (p, body, headers = {}) => request(hubPort, {
    method: 'POST', path: p, body,
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-LocalHub-Token': token, ...headers },
  });
  write = (body, headers) => post('/api/kill', body, headers);
});

// Cleanup stops only processes whose command line points at this test's files, with their
// children, so a PID that was reused by an unrelated process is never touched.
test.after(async () => {
  const { procs } = await snapshot();
  for (const pid of started) {
    const cmd = procs.get(pid)?.cmd || '';
    if (cmd.includes(FIXTURE) || cmd.includes(CLI) || cmd.includes('npm run dev')) await killTree(pid).catch(() => {});
  }
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

const json = async (resP) => {
  const res = await resP;
  return { status: res.status, ...JSON.parse(res.body || '{}') };
};
const getJson = (p) => json(request(hubPort, { path: p }));

// Collects server-sent events until `until(text)` is true.
function readEvents(query, until, ms = 20000) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: hubPort, path: `/api/events${query}`, headers: { Host: `127.0.0.1:${hubPort}` } }, (res) => {
      if (res.statusCode !== 200) return resolve({ status: res.statusCode, text: '' });
      let text = '';
      res.on('data', (c) => {
        text += c;
        if (until(text)) { req.destroy(); resolve({ status: 200, text }); }
      });
    });
    req.on('error', () => {});
    setTimeout(() => { req.destroy(); reject(new Error('no matching event')); }, ms);
  });
}

test('binds to 127.0.0.1 only', async () => {
  const own = (await listPorts()).filter((p) => p.pid === hubPid);
  assert.ok(own.length > 0, 'LocalHub port not found in listing');
  for (const p of own) assert.deepEqual(p.addresses, ['127.0.0.1']);
});

test('lists fixture ports with the right pid', async () => {
  const { ports } = JSON.parse((await request(hubPort, { path: '/api/ports' })).body);
  for (const f of [normal, stuck, tree]) {
    const entry = ports.find((p) => p.port === f.port);
    assert.ok(entry, `port ${f.port} missing`);
    assert.equal(entry.pid, f.pid);
    assert.equal(entry.protected, null);
  }
  const self = ports.find((p) => p.port === hubPort);
  assert.match(self.protected, /LocalHub/);
});

test('sends security headers and no CORS headers', async () => {
  const res = await request(hubPort, { path: '/api/ports', headers: { Origin: 'https://evil.example' } });
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('rejects a foreign Host header (DNS rebinding)', async () => {
  const res = await request(hubPort, { path: '/api/ports', headers: { Host: `evil.example:${hubPort}` } });
  assert.equal(res.status, 403);
});

test('rejects writes without token or from another origin', async () => {
  const body = { port: normal.port, pid: normal.pid };
  assert.equal((await write(body, { 'X-LocalHub-Token': '' })).status, 403);
  assert.equal((await write(body, { 'X-LocalHub-Token': 'f'.repeat(64) })).status, 403);
  assert.equal((await write(body, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await write(JSON.stringify(body), { 'Content-Type': 'text/plain' })).status, 415);
  assert.ok(isAlive(normal.pid));
});

test('validates input and never crashes on bad values', async () => {
  for (const port of ['abc', -1, 0, 70000, '3000 & calc', null, 1.5]) {
    assert.equal((await write({ port, pid: normal.pid })).status, 400, `port ${JSON.stringify(port)}`);
  }
  assert.equal((await write('{bad json')).status, 400);
  assert.equal((await write({ port: normal.port, pid: stuck.pid })).status, 409, 'pid/port mismatch');
  assert.equal((await request(hubPort, { path: '/api/health' })).status, 200, 'server still up');
});

test('refuses to stop LocalHub itself', async () => {
  assert.equal((await write({ port: hubPort, pid: hubPid })).status, 403);
  assert.ok(isAlive(hubPid));
});

test('stops a stuck server without hanging the API', async () => {
  const res = await write({ port: stuck.port, pid: stuck.pid });
  assert.equal(res.status, 200, res.body);
  assert.ok(await waitUntil(() => !isAlive(stuck.pid)));
});

test('stops the whole process tree (no orphaned child)', async () => {
  const res = await write({ port: tree.port, pid: tree.pid });
  assert.equal(res.status, 200, res.body);
  assert.ok(await waitUntil(() => !isAlive(tree.pid) && !isAlive(tree.childPid)), 'child process survived');
  const ports = await listPorts();
  assert.ok(!ports.some((p) => p.port === tree.childPort), 'child port still listening');
});

test('CLI: ports --json and kill --yes', async () => {
  const list = await cli(['ports', '--json']);
  assert.equal(list.code, 0, list.stderr);
  assert.ok(JSON.parse(list.stdout).some((p) => p.port === normal.port));

  // With --port pointing at a running panel, the panel's view is used (it marks itself "self").
  const viaPanel = await cli(['ports', '--json', '--port', String(hubPort)]);
  assert.equal(viaPanel.code, 0, viaPanel.stderr);
  assert.equal(JSON.parse(viaPanel.stdout).find((p) => p.port === hubPort)?.source, 'self');

  assert.notEqual((await cli(['kill', 'abc'])).code, 0);
  const kill = await cli(['kill', String(normal.port), '--yes']);
  assert.equal(kill.code, 0, kill.stderr);
  assert.ok(await waitUntil(() => !isAlive(normal.pid)));
});

let project, devPort;

test('event stream needs the token', async () => {
  assert.equal((await readEvents('', () => true)).status, 403);
});

test('adds a project and reads its scripts and package manager', async () => {
  assert.equal((await json(post('/api/projects', { path: path.join(TMP, 'missing') }))).status, 400);
  const res = await json(post('/api/projects', { path: `"${APP_DIR}"` }));
  assert.equal(res.status, 200, res.error);
  [project] = res.projects;
  assert.equal(project.name, 'fixture-app');
  assert.equal(project.pm, 'npm');
  assert.ok(project.scripts.dev);
  assert.ok(fs.existsSync(path.join(CONFIG_DIR, 'config.json')), 'config saved in the override dir');
  const scan = await json(post('/api/projects/scan', { root: TMP }));
  assert.deepEqual(scan.found.map((f) => [f.name, f.added]), [['fixture-app', true]]);
});

test('runs a script, streams its output and detects the real port', async () => {
  assert.equal((await json(post('/api/run', { id: project.id, script: 'nope' }))).status, 400);
  const events = readEvents(`?token=${token}`, (t) => /"key":"[^"]+:dev".*childPort/.test(t), 30000);
  const res = await json(post('/api/run', { id: project.id, script: 'dev' }));
  assert.equal(res.status, 200, res.error);
  started.add(res.run.pid);
  assert.match((await events).text, /event: log/);

  let entry;
  assert.ok(await waitUntil(async () => {
    entry = (await getJson('/api/ports')).ports.find((p) => p.source === 'localhub' && p.run.projectId === project.id && p.project?.name === 'fixture-app');
    return entry;
  }, 30000), 'running script port not detected');
  assert.ok(await waitUntil(async () => (await getJson('/api/projects')).projects[0].lastPort));
  devPort = (await getJson('/api/projects')).projects[0].lastPort;
  const logsPath = `/api/logs?id=${project.id}&script=dev`;
  assert.equal((await request(hubPort, { path: logsPath })).status, 403, 'logs need the token');
  const { lines } = await json(request(hubPort, { path: logsPath, headers: { 'X-LocalHub-Token': token } }));
  assert.ok(lines.some((l) => l.text.includes(String(devPort))), 'port in output');
  assert.equal((await json(post('/api/run', { id: project.id, script: 'dev' }))).status, 409, 'already running');
});

test('HTTP health check of the running script', async () => {
  const r = await getJson(`/api/check?port=${devPort}`);
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
  assert.equal((await getJson('/api/check?port=abc')).status, 400);
});

test('labels are stored', async () => {
  assert.equal((await json(post('/api/labels', { port: devPort, label: 'my api' }))).status, 200);
  assert.equal((await getJson('/api/ports')).ports.find((p) => p.port === devPort).label, 'my api');
  assert.equal(JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'config.json'), 'utf8')).labels[devPort], 'my api');
});

test('stop ends the script and every child process', async () => {
  const tree = (await getJson('/api/ports')).ports.filter((p) => p.run?.projectId === project.id).map((p) => p.pid);
  assert.equal((await json(post('/api/stop', { id: project.id, script: 'dev' }))).status, 200);
  assert.ok(await waitUntil(() => tree.every((pid) => !isAlive(pid))), 'a child survived');
  assert.ok(await waitUntil(async () => (await getJson('/api/projects')).projects[0].runs.find((r) => r.script === 'dev').stopped === true), 'run not marked as stopped by the user');
  assert.ok(await waitUntil(async () => !(await getJson('/api/ports')).ports.some((p) => p.port === devPort)), 'port still in use');
});

test('port conflict: reports the owner, force stops it and starts', async () => {
  const intruder = await startFixture(undefined, { LOCALHUB_FIXTURE_PORT: String(devPort) });
  const res = await json(post('/api/run', { id: project.id, script: 'dev' }));
  assert.equal(res.status, 409);
  assert.equal(res.conflict.pid, intruder.pid);
  assert.ok(isAlive(intruder.pid), 'nothing stopped without consent');

  const forced = await json(post('/api/run', { id: project.id, script: 'dev', force: true }));
  assert.equal(forced.status, 200, forced.error);
  started.add(forced.run.pid);
  assert.ok(await waitUntil(() => !isAlive(intruder.pid)));
  assert.equal((await json(post('/api/projects/remove', { id: project.id }))).status, 409, 'cannot remove while running');
  assert.equal((await json(post('/api/stop', { id: project.id, script: 'dev' }))).status, 200);
});

test('panel assets, system info, activity and favorites', async () => {
  for (const lang of LOCALES) {
    const res = await request(hubPort, { path: `/locales/${lang}.json` });
    assert.equal(res.status, 200, lang);
    assert.match(res.headers['content-type'], /^application\/json/);
    assert.equal(typeof JSON.parse(res.body)['nav.overview'], 'string', `${lang} is served as the file itself`);
  }
  assert.match((await request(hubPort, { path: '/favicon.svg' })).headers['content-type'], /^image\/svg\+xml/);
  // Every module the panel imports is served, so a new file can't be forgotten in the server's list.
  for (const file of ['app.js', ...fs.readdirSync(new URL('../public/js', import.meta.url)).map((f) => `js/${f}`)]) {
    const res = await request(hubPort, { path: `/${file}` });
    assert.equal(res.status, 200, file);
    assert.match(res.headers['content-type'], /^text\/javascript/, file);
  }

  const sys = await getJson('/api/system');
  assert.ok(sys.memory.total > 0 && sys.cores > 0);
  assert.equal(sys.configDir, CONFIG_DIR);

  assert.equal((await request(hubPort, { path: '/api/activity' })).status, 403, 'activity names share addresses: token only');
  const { activity } = await json(request(hubPort, { path: '/api/activity', headers: { 'X-LocalHub-Token': token } }));
  const types = activity.map((e) => e.type);
  assert.ok(types.includes('project-add') && types.includes('run') && types.includes('kill'), types.join());

  assert.equal((await json(post('/api/projects/favorite', { id: project.id, favorite: true }))).status, 200);
  assert.equal((await getJson('/api/projects')).projects[0].favorite, true);
  assert.equal((await json(post('/api/projects/favorite', { id: 'nope', favorite: true }))).status, 404);
  assert.equal((await json(post('/api/open', { id: 'nope' }))).status, 404);
});

test('stopping a container needs the token and a running container', async () => {
  assert.equal((await json(post('/api/docker/stop', { id: 'abc123def456' }, { 'X-LocalHub-Token': 'x'.repeat(64) }))).status, 403);
  assert.equal((await json(post('/api/docker/stop', { id: 'abc123def456' }))).status, 404);
});

test('network scan refuses public or oversized ranges', async () => {
  assert.equal((await json(post('/api/scan', { cidr: '8.8.8.0/24' }))).status, 400);
  assert.equal((await json(post('/api/scan', { cidr: '10.0.0.0/8' }))).status, 400);
  assert.equal((await json(post('/api/scan', { cidr: '192.168.1.0/24', ports: ['x'] }))).status, 400);
});

test('shutdown stops every script LocalHub started', async () => {
  // In-process server: SIGINT handling on Windows cannot be simulated from a test.
  const port = await freePort();
  const server = createServer({ port, version: 'test' });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const headers = { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` };
  const page = await request(port);
  headers['X-LocalHub-Token'] = /content="([0-9a-f]{64})"/.exec(page.body)[1];
  const { projects } = JSON.parse((await request(port, { path: '/api/projects' })).body);
  const run = JSON.parse((await request(port, { method: 'POST', path: '/api/run', headers, body: { id: projects[0].id, script: 'dev' } })).body).run;
  started.add(run.pid);
  let tree = [];
  assert.ok(await waitUntil(async () => {
    tree = JSON.parse((await request(port, { path: '/api/ports' })).body).ports.filter((p) => p.source === 'localhub').map((p) => p.pid);
    return tree.length >= 2;
  }, 30000));
  await server.shutdown();
  assert.ok(await waitUntil(() => !isAlive(run.pid) && tree.every((pid) => !isAlive(pid))), 'process left behind after shutdown');
});

test('project suggestions leave out registered and hidden folders', async () => {
  const { suggestions } = await getJson('/api/discover');
  assert.ok(Array.isArray(suggestions));
  assert.ok(!suggestions.some((s) => s.path === APP_DIR), 'a registered project is not suggested');
  assert.equal((await json(post('/api/discover/hide', { paths: 'nope' }))).status, 400);
  assert.equal((await json(post('/api/discover/hide', { paths: [path.join(TMP, 'hidden')] }))).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'config.json'), 'utf8')).hidden.slice(-1), [path.join(TMP, 'hidden')]);
});

// `lochub run` in a project folder, with its own LocalHub on a free port and its own config.
function lochubRun(args, env = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, 'run', ...args], {
      cwd: path.join(TMP, 'run-app'), timeout: 60000, env: { ...process.env, LOCALHUB_CONFIG_DIR: path.join(TMP, 'run-config'), ...env },
    }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

test('CLI: run registers the project, streams its output and returns its exit code', async () => {
  const dir = path.join(TMP, 'run-app');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'script.js'), `
    const mode = process.argv[2];
    if (mode === 'fail') { console.log('hello from fail'); console.error('oops'); process.exit(3); }
    require('node:net').createServer().listen(Number(process.env.RUN_PORT), '127.0.0.1', () => { console.log('listening'); setTimeout(() => process.exit(0), 1500); });
  `);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'run-app', scripts: { fail: 'node script.js fail', busy: 'node script.js busy' } }));

  const port = String(await freePort());
  const failed = await lochubRun(['fail', '--port', port]);
  assert.equal(failed.code, 3, failed.stderr);
  assert.match(failed.stdout, /hello from fail/);
  assert.match(failed.stderr, /oops/);
  assert.match(failed.stderr, /run-app  fail/, 'the header names the project and the script');
  const saved = JSON.parse(fs.readFileSync(path.join(TMP, 'run-config', 'config.json'), 'utf8'));
  assert.equal(fs.realpathSync(saved.projects[0].path), fs.realpathSync(dir), 'registered on first use');

  const unknown = await lochubRun(['nope', '--port', port]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /no "nope" task.*fail, busy/);
});

test('CLI: run frees a port the script reports as taken and tries again', async () => {
  const holder = await startFixture(null, { LOCALHUB_FIXTURE_PORT: String(await freePort()) });
  const env = { RUN_PORT: String(holder.port) };
  const port = String(await freePort());

  const refused = await lochubRun(['busy', '--port', port], env);
  assert.equal(refused.code, 1, 'without a terminal it does not stop anything by itself');
  assert.match(refused.stderr, new RegExp(`port ${holder.port} is busy`));
  assert.ok(isAlive(holder.pid));

  const forced = await lochubRun(['busy', '--force', '--port', port], env);
  assert.equal(forced.code, 0, forced.stderr);
  assert.match(forced.stderr, new RegExp(`freed port ${holder.port}`));
  assert.match(forced.stdout, /listening/);
  assert.match(forced.stderr, /→ http:\/\/run-app\.localhost:\d+\//, 'prints the address once the server listens');
  assert.ok(await waitUntil(() => !isAlive(holder.pid)), 'the old owner was stopped');
});

test('projects get a .localhost name that can be changed', async () => {
  const { projects: list } = await getJson('/api/projects');
  const app = list.find((p) => p.path === APP_DIR);
  assert.equal(app.host, 'fixture-app');
  assert.equal((await json(post('/api/projects/host', { id: app.id, host: 'localhub' }))).status, 400);
  assert.equal((await json(post('/api/projects/host', { id: app.id, host: 'Bad Name' }))).status, 400);
  assert.equal((await json(post('/api/projects/host', { id: app.id, host: 'fx' }))).project.host, 'fx');
  assert.equal((await json(post('/api/projects/host', { id: app.id, host: 'fixture-app' }))).status, 200);
});

test('name.localhost on the panel port reaches the running dev server', async () => {
  const { projects: list } = await getJson('/api/projects');
  const app = list.find((p) => p.path === APP_DIR);
  const host = `${app.host}.localhost:${hubPort}`;
  const stopped = await request(hubPort, { headers: { Host: host } });
  assert.equal(stopped.status, 502);
  assert.match(stopped.body, /is not running/);
  const run = await json(post('/api/run', { id: app.id, script: 'dev' }));
  assert.equal(run.status, 200, run.error);
  started.add(run.run.pid);
  try {
    assert.ok(await waitUntil(async () => (await request(hubPort, { headers: { Host: host } })).body === 'ok', 15000), 'forwarded to the fixture server');
    const url = `http://${app.host}.localhost:${hubPort}/`;
    const { ports } = await getJson('/api/ports');
    assert.ok(ports.some((p) => p.run?.projectId === app.id && p.url === url), 'port objects carry the address');
    assert.ok(ports.filter((p) => p.source === 'system').every((p) => p.url === null));
    assert.equal((await getJson('/api/projects')).projects.find((p) => p.id === app.id).url, url);
    assert.equal((await request(hubPort, { headers: { Host: `nope.localhost:${hubPort}` } })).status, 404);
    assert.equal((await request(hubPort, { path: '/api/health', headers: { Host: `localhub.localhost:${hubPort}` } })).status, 200, 'localhub.localhost is the panel');
  } finally {
    await json(post('/api/stop', { id: app.id, script: 'dev' }));
  }
});
test('QR codes only for http links to private addresses', async () => {
  const qr = (text) => request(hubPort, { path: `/api/qr?text=${encodeURIComponent(text)}` });
  const ok = await qr('http://192.168.1.20:5173/');
  assert.equal(ok.status, 200);
  assert.match(ok.headers['content-type'], /^image\/svg\+xml/);
  for (const bad of ['http://8.8.8.8:80/', 'https://192.168.1.20:5173/', 'http://192.168.1.20/', 'javascript:alert(1)', 'http://192.168.1.20:5173/x?y']) {
    assert.equal((await qr(bad)).status, 400, bad);
  }
});

test('a failing script is recorded with its error; reading failures needs the token', async () => {
  fs.writeFileSync(path.join(APP_DIR, 'package.json'), JSON.stringify({ name: 'fixture-app', scripts: { dev: `node "${FIXTURE}" tree`, boom: 'node -e "console.error(\'Error: boom\');process.exit(2)"' } }));
  const { projects: list } = await getJson('/api/projects');
  const app = list.find((p) => p.path === APP_DIR);
  assert.equal((await json(post('/api/run', { id: app.id, script: 'boom' }))).status, 200);
  const failures = async () => JSON.parse((await request(hubPort, { path: '/api/failures', headers: { 'X-LocalHub-Token': token } })).body).failures;
  assert.ok(await waitUntil(async () => (await failures()).some((f) => f.script === 'boom')), 'recorded');
  const f = (await failures()).find((x) => x.script === 'boom');
  assert.equal(f.exitCode, 2);
  assert.equal(f.summary, 'Error: boom');
  assert.equal((await request(hubPort, { path: '/api/failures' })).status, 403);
  assert.equal((await json(post('/api/failures/clear', {}))).status, 200);
  assert.deepEqual(await failures(), []);
});
