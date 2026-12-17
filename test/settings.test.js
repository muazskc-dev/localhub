// Settings: validation, how scripts run with them, and what they change, against an in-process
// LocalHub with its own config folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { applyPatch, argsFor, envFor, globalSettings, parseEnvFile, portSettings, projectSettings, splitArgs } from '../src/settings.js';
import { commandFor } from '../src/runner.js';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-settings-'));
process.env.LOCALHUB_CONFIG_DIR = path.join(TMP, 'config');
process.env.LOCALHUB_GATEWAY_PORTS = '0';
const { createServer } = await import('../src/server.js');
const APP = path.join(TMP, 'app');
fs.mkdirSync(APP);
fs.writeFileSync(path.join(APP, 'show.js'), `
  const env = (k) => process.env[k] ?? '-';
  console.log('ENV', env('PORT'), env('NODE_ENV'), env('HOST'), env('FROM_FILE'), 'ARGS', process.argv.slice(2).join(' '));
`);
fs.writeFileSync(path.join(APP, 'listen.js'), `
  require('node:http').createServer((q, s) => s.end('up')).listen(Number(process.env.PORT), '127.0.0.1', () => console.log('listening'));
  setTimeout(() => process.exit(0), 4000);
`);
fs.writeFileSync(path.join(APP, '.env.local'), '# comment\nexport FROM_FILE="from file"\nOTHER=1\n');
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({
  name: 'app', scripts: { show: 'node show.js', crash: 'node -e "process.exit(1)"', listen: 'node listen.js' },
}));

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const waitUntil = async (fn, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await fn()) return true;
  return false;
};

// An in-process LocalHub plus a small client for it.
async function hub(options = {}) {
  const port = await freePort();
  const opened = [];
  const server = createServer({ port, version: 'test', openUrl: (u) => opened.push(u), restartBaseMs: 30, ...options });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  const token = /content="([0-9a-f]{64})"/.exec(page)[1];
  const call = async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, 'X-LocalHub-Token': token },
    });
    return { status: res.status, ...(await res.json()) };
  };
  return { server, port, opened, get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}), close: () => server.shutdown() };
}

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

test('validators accept good values and reject bad ones with a message', () => {
  assert.deepEqual(projectSettings({ port: 5173, expose: true, nodeEnv: 'production', envFile: '.env.local', args: { dev: ' --host  --open ' }, displayName: '' }),
    { port: 5173, expose: true, nodeEnv: 'production', envFile: '.env.local', args: { dev: '--host --open' }, displayName: null });
  for (const bad of [{ args: { dev: 'a && b' } }, { args: { dev: '"x"' } }, { port: 70000 }, { envFile: '../secrets' }, { envFile: 'C:/x/.env' }, { pm: 'npx' }, { color: 'red' }, { autoStart: 'yes' }]) {
    assert.throws(() => projectSettings(bad), Error, JSON.stringify(bad));
  }
  assert.deepEqual(portSettings({ healthPath: '/health', protect: true, note: '  db  ' }), { healthPath: '/health', protect: true, note: 'db' });
  assert.throws(() => portSettings({ healthPath: 'health' }));
  assert.deepEqual(globalSettings({ staleHours: 2, scanPorts: [3000, 3000, 8080] }), { staleHours: 2, scanPorts: [3000, 8080] });
  assert.throws(() => globalSettings({ staleHours: 0 }));
  assert.throws(() => splitArgs('a | b'));
  assert.deepEqual(applyPatch({ port: 1, args: { a: 'x' } }, { port: null, args: { a: '', b: '--y' } }), { args: { b: '--y' } });
});

test('env files parse like dotenv; settings become the script environment and arguments', () => {
  assert.deepEqual(parseEnvFile('# c\nexport A=1\nB="x y"\nC=\'z\'\nD=a=b\nE=v # note\nbad line\n'), { A: '1', B: 'x y', C: 'z', D: 'a=b', E: 'v' });
  assert.deepEqual(envFor({ path: APP, port: 4100, nodeEnv: 'test', expose: true, envFile: '.env.local' }),
    { FROM_FILE: 'from file', OTHER: '1', PORT: '4100', NODE_ENV: 'test', HOST: '0.0.0.0', HOSTNAME: '0.0.0.0' });
  assert.throws(() => envFor({ path: APP, envFile: '.env.missing' }), /Cannot read/);
  assert.deepEqual(commandFor('npm', 'dev', ['--host']), ['run', 'dev', '--', '--host']);
  assert.deepEqual(commandFor('pnpm', 'dev', ['--host']), ['run', 'dev', '--host']);
  assert.deepEqual(commandFor('npm', 'dev'), ['run', 'dev']);
  assert.deepEqual(argsFor({ expose: true }, 'dev', 'vite'), ['--host'], 'Vite needs --host to listen on the network');
  assert.deepEqual(argsFor({ expose: true, args: { dev: '--host=0.0.0.0' } }, 'dev', 'vite'), ['--host=0.0.0.0']);
});

test('settings are saved, survive a restart and change how a script runs', async () => {
  const a = await hub();
  try {
    const { projects: [p] } = await a.post('/api/projects', { path: APP });
    const port = await freePort();
    const saved = await a.post('/api/projects/settings', { id: p.id, port, nodeEnv: 'production', expose: true, envFile: '.env.local', args: { show: '--flag=1 two' }, displayName: 'My App', hiddenScripts: ['crash'] });
    assert.equal(saved.status, 200, saved.error);
    assert.equal(saved.project.name, 'My App');
    assert.equal(saved.project.packageName, 'app');
    assert.deepEqual(saved.project.envFiles, ['.env.local']);
    assert.equal((await a.post('/api/projects/settings', { id: p.id, args: { show: 'a;b' } })).status, 400);

    assert.equal((await a.post('/api/run', { id: p.id, script: 'show' })).status, 200);
    let line = '';
    assert.ok(await waitUntil(async () => (line = (await a.get(`/api/logs?id=${p.id}&script=show`)).lines.map((l) => l.text).find((t) => t.startsWith('ENV')) ?? '')));
    assert.equal(line, `ENV ${port} production 0.0.0.0 from file ARGS --flag=1 two`);
  } finally {
    await a.close();
  }
  const b = await hub();
  try {
    const { projects: [p] } = await b.get('/api/projects');
    assert.equal(p.name, 'My App', 'kept in config.json');
    assert.equal(p.nodeEnv, 'production');
    assert.deepEqual(p.hiddenScripts, ['crash']);
  } finally {
    await b.close();
  }
});

test('a fixed port held by another process is a conflict before starting', async () => {
  const a = await hub();
  const blocker = net.createServer();
  try {
    const { projects: [p] } = await a.get('/api/projects');
    await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
    await a.post('/api/projects/settings', { id: p.id, port: blocker.address().port });
    const res = await a.post('/api/run', { id: p.id, script: 'show' });
    assert.equal(res.status, 409);
    assert.equal(res.conflict.port, blocker.address().port);
  } finally {
    blocker.close();
    await a.close();
  }
});

test('restart on crash backs off, gives up after five tries, and Stop cancels a waiting restart', async () => {
  const a = await hub();
  try {
    const { projects: [p] } = await a.get('/api/projects');
    await a.post('/api/projects/settings', { id: p.id, port: null, restartOnCrash: true });
    await a.post('/api/run', { id: p.id, script: 'crash' });
    assert.ok(await waitUntil(async () => (await a.get('/api/activity')).activity.some((e) => e.type === 'restart-gave-up'), 20000), 'gave up');
    const restarts = (await a.get('/api/activity')).activity.filter((e) => e.type === 'restart');
    assert.equal(restarts.length, 5);
    assert.deepEqual(restarts.map((e) => e.attempt), [1, 2, 3, 4, 5]);
  } finally {
    await a.close();
  }
  const b = await hub({ restartBaseMs: 1500 });
  try {
    const { projects: [p] } = await b.get('/api/projects');
    await b.post('/api/run', { id: p.id, script: 'crash' });
    assert.ok(await waitUntil(async () => (await b.get('/api/activity')).activity.some((e) => e.type === 'restart')));
    assert.equal((await b.post('/api/stop', { id: p.id, script: 'crash' })).status, 200, 'Stop cancels the waiting restart');
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal((await b.get('/api/activity')).activity.filter((e) => e.type === 'restart').length, 1, 'no second attempt');
  } finally {
    await b.close();
  }
});

test('start with LocalHub and open when ready', async () => {
  const setup = await hub();
  const { projects: [p] } = await setup.get('/api/projects');
  await setup.post('/api/projects/settings', { id: p.id, restartOnCrash: false, autoStart: true, defaultScript: 'listen', openOnReady: true, port: await freePort() });
  await setup.close();
  const a = await hub({ autoStart: true });
  try {
    assert.ok(await waitUntil(async () => (await a.get('/api/projects')).projects[0].runs.some((r) => r.script === 'listen')), 'started with LocalHub');
    assert.ok(await waitUntil(() => a.opened.length > 0, 8000), 'opened once it listened');
    assert.match(a.opened[0], /^http:\/\/app\.localhost:\d+\/$/);
  } finally {
    await a.close();
  }
});

test('port settings: protection, health path, pin and note', async () => {
  const a = await hub();
  const target = http.createServer((req, res) => {
    res.statusCode = req.url === '/health' ? 204 : 404;
    res.end();
  });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  const port = target.address().port;
  // A separate process to stop, so the test does not stop itself.
  const child = spawn(process.execPath, ['-e', "require('node:net').createServer().listen(0,'127.0.0.1',function(){console.log(this.address().port)})"], { stdio: ['ignore', 'pipe', 'ignore'] });
  const childPort = Number(await new Promise((r) => child.stdout.once('data', r)));
  try {
    assert.equal((await a.post('/api/ports/settings', { port, healthPath: '/health', pinned: true, note: 'api' })).status, 200);
    assert.equal((await a.get(`/api/check?port=${port}`)).status, 204, 'checks the health path');
    const entry = (await a.get('/api/ports')).ports.find((x) => x.port === port);
    assert.equal(entry.pinned, true);
    assert.equal(entry.note, 'api');

    await a.post('/api/ports/settings', { port: childPort, protect: true });
    const refused = await a.post('/api/kill', { port: childPort, pid: child.pid });
    assert.equal(refused.status, 403);
    assert.match(refused.error, /protected/);
    assert.equal((await a.post('/api/kill', { port: childPort, pid: child.pid, override: true })).status, 200, 'a confirmed single Stop');
    assert.equal((await a.post('/api/ports/settings', { port: childPort, protect: false })).portSettings.protect, undefined);
  } finally {
    child.kill();
    target.close();
    await a.close();
  }
});

test('global settings: validated, saved, scan ports and log lines take effect', async () => {
  const a = await hub();
  try {
    assert.equal((await a.post('/api/settings', { staleHours: 0 })).status, 400);
    const { settings } = await a.post('/api/settings', { staleHours: 2, logLines: 200, scanPorts: [4321] });
    assert.equal(settings.staleHours, 2);
    assert.equal(settings.gatewayPorts, true, 'defaults fill the rest');
    assert.deepEqual((await a.get('/api/settings')).settings.scanPorts, [4321]);
  } finally {
    await a.close();
  }
});
