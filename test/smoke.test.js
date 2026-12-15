'use strict';
// End-to-end smoke test: starts LocalHub and throwaway fixture servers on random 127.0.0.1
// ports, then exercises listing, security checks and process-tree termination.
// Only processes started by this file are ever stopped.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { isAlive, listPorts } = require('../src/system');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'localhub.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'server.js');
const started = new Set();

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startFixture(mode) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [FIXTURE, ...(mode ? [mode] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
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

let hubPort, hubPid, token, write;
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
  write = (body, headers = {}) => request(hubPort, {
    method: 'POST', path: '/api/kill', body,
    headers: { 'Content-Type': 'application/json', Origin: origin, 'X-LocalHub-Token': token, ...headers },
  });
});

test.after(() => {
  for (const pid of started) if (isAlive(pid)) try { process.kill(pid); } catch { /* gone */ }
});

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

  assert.notEqual((await cli(['kill', 'abc'])).code, 0);
  const kill = await cli(['kill', String(normal.port), '--yes']);
  assert.equal(kill.code, 0, kill.stderr);
  assert.ok(await waitUntil(() => !isAlive(normal.pid)));
});
