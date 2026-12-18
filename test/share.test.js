// Shares: the door's rules and the tunnel processes, with a stand-in for cloudflared.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-share-'));
process.env.LOCALHUB_CONFIG_DIR = TMP;
const FAKE = path.join(import.meta.dirname, 'fixtures', 'fake-cloudflared.js');
const { ShareManager, checkBasicAuth, saveToken, hasToken, forgetToken, installHint, newPassword } = await import('../src/share.js');

let dev;
let route;
test.before(async () => {
  dev = http.createServer((req, res) => res.end(JSON.stringify({ method: req.method, host: req.headers.host, auth: req.headers.authorization ?? null })));
  dev.on('upgrade', (req, socket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(d));
    socket.on('end', () => socket.end());
  });
  await new Promise((r) => dev.listen(0, '127.0.0.1', r));
  route = { port: dev.address().port, address: '127.0.0.1', name: 'app' };
});
test.after(() => {
  dev.closeAllConnections();
  dev.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

const manager = (extra = {}) => new ShareManager({ resolve: async () => route, cloudflared: () => FAKE, domainPort: 0, ...extra });
const doorPort = (m, id) => m.shares.get(id).server.address().port;
function request(port, { method = 'GET', path: p = '/', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
const basic = (pass) => `Basic ${Buffer.from(`anyone:${pass}`).toString('base64')}`;

test('basic auth accepts any user name with the right password only', () => {
  assert.equal(checkBasicAuth(basic('s3cret'), 's3cret'), true);
  assert.equal(checkBasicAuth(basic('wrong'), 's3cret'), false);
  assert.equal(checkBasicAuth('Bearer x', 's3cret'), false);
  assert.equal(checkBasicAuth(undefined, 's3cret'), false);
  assert.equal(newPassword().length, 12);
  assert.match(installHint('win32'), /winget install --id Cloudflare\.cloudflared/);
});

test('a quick share gets its trycloudflare address; the door forwards with the Host rewritten', async () => {
  const m = manager();
  const share = await m.start({ kind: 'quick', target: { port: route.port }, name: 'app' });
  try {
    assert.equal(share.url, 'https://fake-share-words.trycloudflare.com/');
    const res = await request(doorPort(m, share.id), { path: '/page?token=secret', headers: { host: 'fake-share-words.trycloudflare.com' } });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).host, `localhost:${route.port}`);
    const { stats } = m.list()[0];
    assert.equal(stats.requests, 1);
    assert.deepEqual(Object.keys(stats.recent[0]).sort(), ['method', 'path', 'status', 't'], 'no addresses kept');
    assert.equal(stats.recent[0].path, '/page', 'query strings are not kept');
  } finally {
    m.stopAll();
  }
});

test('password, view only and expiry are enforced at the door', async () => {
  const m = manager();
  const share = await m.start({ kind: 'quick', target: { port: route.port }, name: 'app', password: 'pw-123', viewOnly: true, expiresIn: 15 });
  try {
    const port = doorPort(m, share.id);
    const anon = await request(port);
    assert.equal(anon.status, 401);
    assert.match(anon.headers['www-authenticate'], /^Basic/);
    for (let i = 0; i < 20; i++) assert.equal((await request(port, { headers: { authorization: basic('nope') } })).status, 401);
    const ok = await request(port, { headers: { authorization: basic('pw-123') } });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).auth, null, 'the door password is not passed to the app');
    assert.equal((await request(port, { method: 'POST', headers: { authorization: basic('pw-123') } })).status, 405);
    // Brute force: after 30 wrong passwords in a minute even the right one waits.
    for (let i = 0; i < 10; i++) await request(port, { headers: { authorization: basic('nope') } });
    const limited = await request(port, { headers: { authorization: basic('pw-123') } });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers['retry-after'], '60');
    m.shares.get(share.id).expiresAt = Date.now() - 1;
    assert.equal((await request(port, { headers: { authorization: basic('pw-123') } })).status, 410);
  } finally {
    m.stopAll();
  }
});

test('expiry stops the share and closes open WebSockets', async () => {
  const m = manager();
  const share = await m.start({ kind: 'quick', target: { port: route.port }, name: 'app' });
  const port = doorPort(m, share.id);
  const socket = await new Promise((resolve) => {
    http.request({ host: '127.0.0.1', port, agent: false, headers: { Connection: 'Upgrade', Upgrade: 'websocket' } }).on('upgrade', (res, s) => resolve(s)).end();
  });
  const closed = new Promise((r) => socket.on('close', r));
  m.stop(share.id, 'expired');
  await closed;
  assert.equal(m.list().length, 0);
});

test('cloudflared that exits at once fails the share and leaves no door', async () => {
  process.env.FAKE_CF_MODE = 'die';
  try {
    const m = manager();
    await assert.rejects(m.start({ kind: 'quick', target: { port: route.port }, name: 'app' }), /cloudflared stopped .*failed to connect/);
    assert.equal(m.list().length, 0);
  } finally {
    delete process.env.FAKE_CF_MODE;
  }
});

test('missing cloudflared says how to install it', async () => {
  const m = manager({ cloudflared: () => null });
  await assert.rejects(m.start({ kind: 'quick', target: { port: route.port }, name: 'app' }), /not installed: download it from the Shares page, or install it with/);
});

test('own domain: needs a token, routes by host, unknown hosts get 404', async () => {
  const m = manager();
  await assert.rejects(m.start({ kind: 'domain', hostname: 'demo.example.com', target: {}, name: 'app' }), /tunnel token first/);
  assert.throws(() => saveToken('short'), /does not look like/);
  saveToken('e'.repeat(120));
  assert.equal(hasToken(), true);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(TMP, 'tunnel-token')).mode & 0o777, 0o600);
  process.env.FAKE_CF_MODE = 'domain';
  try {
    await assert.rejects(m.start({ kind: 'domain', hostname: 'not a host', target: {}, name: 'app' }), /domain name/);
    const share = await m.start({ kind: 'domain', hostname: 'Demo.Example.com', target: { port: route.port }, name: 'app' });
    assert.equal(share.url, 'https://demo.example.com/');
    const port = m.domain.servers[0].address().port;
    assert.equal((await request(port, { headers: { host: 'demo.example.com' } })).status, 200);
    assert.equal((await request(port, { headers: { host: 'other.example.com' } })).status, 404);
    m.stop(share.id);
    assert.equal(m.domain, null, 'the domain tunnel stops with its last share');
  } finally {
    delete process.env.FAKE_CF_MODE;
    m.stopAll();
    forgetToken();
  }
});

test('server: share a port, list it with the token, refuse LocalHub and protected ports, stop on shutdown', async () => {
  process.env.LOCALHUB_CLOUDFLARED = FAKE;
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  const { createServer } = await import('../src/server.js');
  const net = await import('node:net');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = createServer({ port, version: 'test' });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  const token = /content="([0-9a-f]{64})"/.exec(page)[1];
  const call = async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, body: body && JSON.stringify(body), headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token } });
    return { status: res.status, ...(await res.json()) };
  };
  // A dev server in its own process: one inside this process would count as LocalHub itself.
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, ['-e', "require('node:http').createServer((q, s) => s.end('dev')).listen(0, '127.0.0.1', function () { console.log(this.address().port); })"], { stdio: ['ignore', 'pipe', 'ignore'] });
  const devPort = Number(await new Promise((r) => child.stdout.once('data', r)));
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/shares`)).status, 403, 'needs the token');
    const made = await call('POST', '/api/shares', { port: devPort, password: true, expiresIn: 60, viewOnly: true });
    assert.equal(made.status, 200, made.error);
    assert.equal(made.share.url, 'https://fake-share-words.trycloudflare.com/');
    assert.equal(made.share.password.length, 12, 'a generated password');
    const listed = await call('GET', '/api/shares');
    assert.equal(listed.shares.length, 1);
    assert.equal(listed.cloudflared, true);
    assert.equal(listed.token, false);
    assert.equal((await call('POST', '/api/shares', { port: server.address().port })).status, 403, 'LocalHub itself is never shared');
    assert.equal((await call('POST', '/api/shares', { port: devPort, expiresIn: 7 })).status, 400);
    await call('POST', '/api/ports/settings', { port: devPort, protect: true });
    assert.equal((await call('POST', '/api/shares', { port: devPort })).status, 403, 'protected ports are not shared');
  } finally {
    child.kill();
    await server.shutdown();
    delete process.env.LOCALHUB_CLOUDFLARED;
  }
});

test('CLI: lochub share without cloudflared and without a terminal says how to get it', async () => {
  const { execFile } = await import('node:child_process');
  const env = { ...process.env, LOCALHUB_CONFIG_DIR: TMP, PATH: '', Path: '', ProgramFiles: TMP, 'ProgramFiles(x86)': TMP };
  delete env.LOCALHUB_CLOUDFLARED;
  const cli = path.join(import.meta.dirname, '..', 'bin', 'localhub.js');
  const res = await new Promise((resolve) => execFile(process.execPath, [cli, 'share', '3000'], { env }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stderr })));
  assert.equal(res.code, 1);
  assert.match(res.stderr, /sharing needs cloudflared: run again with --yes to download it, or Install it with: /);
});
