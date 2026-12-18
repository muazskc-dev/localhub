// Docker Compose services, Start together and monorepo packages. Temp folders and local
// node processes only; Docker itself is never called (it is not needed for these tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { orderServices } from '../src/adapters.js';
import * as projects from '../src/projects.js';
import { parseDockerPs } from '../src/system.js';
import { annotate } from '../src/insights.js';
import { Runner } from '../src/runner.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-compose-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
function folder(name, files) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), body);
  }
  return dir;
}

test('compose: services come after the ones they depend on, with their published ports', () => {
  const order = orderServices({
    web: { depends_on: { api: { condition: 'service_started' } }, ports: [{ published: '3000', target: 3000 }] },
    api: { depends_on: ['db', 'cache'] },
    db: { ports: [{ published: '5432', target: 5432 }, { target: 9999 }] },
    cache: {},
  });
  assert.deepEqual(order.map((s) => s.name), ['db', 'cache', 'api', 'web']);
  assert.deepEqual(order[0].ports, [5432]);
});

test('compose: without Docker the project is found and says why it has no services', () => {
  const dir = folder('stack', { 'compose.yaml': 'services:\n  db:\n    image: postgres\n' });
  const saved = process.env.PATH;
  process.env.PATH = '';
  try {
    const info = projects.inspect(dir);
    assert.deepEqual(info.kinds, ['compose']);
    assert.deepEqual(info.services, []);
    assert.match(info.composeError, /not installed|docker/i);
  } finally {
    process.env.PATH = saved;
  }
  assert.ok(projects.scanRoot(tmp).includes(dir));
});

test('compose: a container port belongs to its project and service run, and stays a Docker port', () => {
  const dir = folder('shop', {});
  const [c] = parseDockerPs(JSON.stringify({ ID: 'abc123abc123', Names: 'shop-db-1', Image: 'postgres', Ports: '0.0.0.0:5432->5432/tcp',
    Labels: `com.docker.compose.project=shop,com.docker.compose.project.working_dir=${dir},com.docker.compose.service=db` }));
  assert.equal(c.composeDir, dir);
  assert.equal(c.service, 'db');
  const project = { id: 'p1', name: 'shop', path: dir };
  const [port] = annotate([{ port: 5432, pid: 77, name: 'com.docker.backend.exe', addresses: ['0.0.0.0'], cmd: '' }], {
    procs: new Map(), runs: [{ projectId: 'p1', script: 'db', service: 'db', pid: 1 }], projects: [project], labels: {}, containers: [c],
  });
  assert.equal(port.source, 'docker');
  assert.equal(port.project.id, 'p1');
  assert.deepEqual(port.run, { projectId: 'p1', script: 'db' });
});

test('runner: a stop command runs after the process is gone (docker compose stop)', async () => {
  const dir = folder('stopper', { 'up.js': 'setInterval(() => {}, 1000);', 'stop.js': "require('fs').writeFileSync('stopped.txt', process.argv[2]);" });
  const runner = new Runner();
  const node = process.execPath.includes(' ') ? 'node' : process.execPath;
  runner.start({ id: 'x', path: dir }, 'db', { kind: 'compose', program: node, args: ['up.js'], display: 'up', service: 'db', stop: { program: node, args: ['stop.js', 'db'] } });
  await new Promise((r) => setTimeout(r, 500));
  await runner.stop('x', 'db');
  assert.equal(fs.readFileSync(path.join(dir, 'stopped.txt'), 'utf8'), 'db');
});

test('monorepo: workspace packages that can start are found under the root', () => {
  const root = folder('mono', {
    'package.json': JSON.stringify({ name: 'mono', private: true, workspaces: ['apps/*', 'packages/ui', '!apps/legacy'] }),
    'apps/web/package.json': JSON.stringify({ name: 'web', scripts: { dev: 'next dev' } }),
    'apps/docs/package.json': JSON.stringify({ name: 'docs', scripts: { build: 'x' } }), // nothing to start
    'packages/ui/package.json': JSON.stringify({ name: 'ui', scripts: { storybook: 'storybook' } }),
    'services/api/go.mod': 'module api\n', 'services/api/main.go': 'package main\n',
    'go.work': 'go 1.23\n\nuse (\n\t./services/api\n)\n',
  });
  const found = projects.workspacePackages(root).map((d) => path.relative(root, d).replace(/\\/g, '/')).sort();
  assert.deepEqual(found, ['apps/web', 'services/api']);
  const scanned = projects.scanRoot(tmp);
  assert.ok(scanned.includes(path.join(root, 'apps', 'web')));

  const pnpm = folder('pnpm', { 'package.json': '{"name":"p"}', 'pnpm-workspace.yaml': "packages:\n  - 'apps/*'  # apps\n", 'apps/site/package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
  assert.equal(projects.workspacePackages(pnpm).length, 1);
  const cargo = folder('cargo', { 'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n', 'crates/cli/Cargo.toml': '[package]\nname = "cli"\n', 'crates/cli/src/main.rs': '' });
  assert.equal(projects.workspacePackages(cargo).length, 1);
});

test('server: Start together runs steps in order, stops at a failing one, and Stop all ends them', async () => {
  const net = await import('node:net');
  const dir = folder('together', {
    'migrate.js': 'process.exit(0);',
    'api.js': "require('http').createServer((q, s) => s.end('ok')).listen(0, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}`); });",
    'bad.js': 'process.exit(3);',
  });
  process.env.LOCALHUB_CONFIG_DIR = path.join(tmp, 'config');
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  const { createServer } = await import('../src/server.js');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = createServer({ port, version: 'test', openUrl: () => {} });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  try {
    const token = /content="([0-9a-f]{64})"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())[1];
    const call = async (p, body) => (await fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token } })).json();
    const { projects: [p] } = await call('/api/projects', { path: dir });
    await call('/api/projects/settings', { id: p.id, commands: { migrate: 'node migrate.js', api: 'node api.js', bad: 'node bad.js' }, startTogether: ['migrate', 'api'] });

    const ok = await call('/api/projects/start-together', { id: p.id });
    assert.deepEqual(ok, { steps: [{ script: 'migrate', state: 'started' }, { script: 'api', state: 'started' }], failed: null });

    await call('/api/projects/settings', { id: p.id, startTogether: ['api', 'bad'] });
    const failed = await call('/api/projects/start-together', { id: p.id });
    assert.deepEqual(failed.steps, [{ script: 'api', state: 'running' }]);
    assert.deepEqual(failed.failed, { script: 'bad', reason: 'it exited with code 3' });

    assert.deepEqual(await call('/api/projects/stop-all', { id: p.id }), { stopped: ['api'] });

    // wait: the answer comes once the server listens, with its port and address.
    const waited = await call('/api/run', { id: p.id, script: 'api', wait: true });
    assert.equal(waited.ready, true, waited.reason);
    assert.ok(waited.port > 0, JSON.stringify(waited));
    assert.match(waited.url, /^http:\/\/together\.localhost/, "the named address");
    assert.equal((await call('/api/run', { id: p.id, script: 'bad', wait: true })).reason, 'it exited with code 3');
    await call('/api/projects/stop-all', { id: p.id });

    // An oversized body gets a 413 answer, not a cut connection.
    const big = await fetch(`http://127.0.0.1:${port}/api/settings`, { method: 'POST', body: JSON.stringify({ x: 'a'.repeat(200_000) }), headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token } });
    assert.equal(big.status, 413);
  } finally {
    await server.shutdown();
  }
});

test('runner: carriage returns rewrite the line and a line that never ends stays bounded', async () => {
  const dir = folder('progress', { 'p.js': "process.stdout.write('10%\\r55%\\r100%\\nnext\\r\\n'); process.stdout.write('x'.repeat(200000)); process.stdout.write('\\rdone');" });
  const runner = new Runner();
  const node = process.execPath.includes(' ') ? 'node' : process.execPath;
  runner.start({ id: 'p', path: dir }, 'p', { kind: 'custom', program: node, args: ['p.js'], display: 'p' });
  await new Promise((r) => runner.on('run', (run) => run.status !== 'running' && r()));
  await new Promise((r) => setTimeout(r, 100));
  const texts = runner.lines('p', 'p').map((l) => l.text);
  assert.deepEqual(texts.slice(1, 4), ['100%', 'next', 'done']);
});
