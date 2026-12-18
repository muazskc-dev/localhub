// CPU and memory history, project labels (framework, git branch) and CPU time parsing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUsage } from '../src/usage.js';
import { framework, gitBranch } from '../src/projects.js';
import { parseCpuTime, parsePs, parseWinProcs } from '../src/system.js';

test('CPU % of a project is its process tree\'s CPU time over the wall time, for the whole computer', () => {
  let t = 1_000_000;
  const usage = createUsage({ cores: 4, now: () => t });
  const procs = (cpuA, cpuB) => new Map([
    [10, { pid: 10, ppid: 1, uptime: 100, cpu: cpuA, memory: 50e6 }],
    [11, { pid: 11, ppid: 10, uptime: 90, cpu: cpuB, memory: 30e6 }], // a child: counted with its parent
    [20, { pid: 20, ppid: 1, uptime: 100, cpu: 5, memory: 10e6 }],
  ]);
  usage.sample(procs(1, 1), new Map([['web', [10]]]));
  assert.equal(usage.of('web').cpu, 0, 'the first sample has nothing to compare with');
  t += 5000;
  usage.sample(procs(2, 3), new Map([['web', [10]]])); // 3 CPU seconds in 5 s on 4 cores = 15 %
  assert.deepEqual({ cpu: usage.of('web').cpu, mem: usage.of('web').mem }, { cpu: 15, mem: 80e6 });
  assert.equal(usage.of('web').history.length, 2);
  assert.equal(usage.dev().at(-1).cpu, 15, 'dev processes add up the projects');
  t += 500;
  usage.sample(procs(9, 9), new Map([['web', [10]]]));
  assert.equal(usage.of('web').history.length, 2, 'samples closer than 1.5 s are skipped');
  t += 11 * 60_000;
  usage.sample(procs(9, 9), new Map());
  assert.equal(usage.of('web').running, false, 'a project with no processes is not running');
  assert.ok(usage.dev().every((s) => t - s.t <= 10 * 60_000), 'only 10 minutes are kept');
});

test('framework from package.json, git branch from .git/HEAD', () => {
  assert.equal(framework({ dependencies: { next: '15', react: '19' } }), 'Next.js');
  assert.equal(framework({ devDependencies: { vite: '6', '@vitejs/plugin-react': '4' } }), 'Vite');
  assert.equal(framework({ devDependencies: { '@sveltejs/kit': '2', vite: '6' } }), 'SvelteKit');
  assert.equal(framework({ dependencies: { express: '5' } }), 'Express');
  assert.equal(framework({ dependencies: { lodash: '4' } }), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-git-'));
  assert.equal(gitBranch(dir), null);
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/feat/checkout\n');
  assert.equal(gitBranch(dir), 'feat/checkout');
  fs.writeFileSync(path.join(dir, '.git', 'HEAD'), '3f2a9c1d8e7b6a5f4e3d2c1b0a9f8e7d6c5b4a39\n');
  assert.equal(gitBranch(dir), '3f2a9c1', 'a detached HEAD shows the short commit');
  fs.rmSync(path.join(dir, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'real-git'));
  fs.writeFileSync(path.join(dir, 'real-git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(dir, '.git'), `gitdir: ${path.join(dir, 'real-git')}\n`); // a worktree
  assert.equal(gitBranch(dir), 'main');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cumulative CPU time from ps and from Windows', () => {
  assert.equal(parseCpuTime('00:01:05'), 65);
  assert.equal(parseCpuTime('1-02:00:00'), 93600);
  assert.equal(parseCpuTime('0:01.50'), 1.5, 'macOS prints fractions');
  assert.equal(parseCpuTime('garbage'), null);
  const ps = parsePs('  42     1  2048    01:00 00:00:07 node server.js\n', '  42 node\n');
  assert.equal(ps.get(42).cpu, 7);
  assert.equal(ps.get(42).cmd, 'node server.js');
  assert.equal(parseWinProcs(JSON.stringify([{ pid: 5, ppid: 1, name: 'node.exe', cmd: 'node x', up: 9, mem: 100, cpu: 2.5 }])).get(5).cpu, 2.5);
});

test('server: projects carry usage and labels, the system its history, and the editor opens by URL scheme', async () => {
  const net = await import('node:net');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-usage-'));
  process.env.LOCALHUB_CONFIG_DIR = path.join(dir, 'config');
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  const app = path.join(dir, 'my app#2');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'shop', scripts: { dev: 'node x' }, dependencies: { next: '15' } }));
  const { createServer } = await import('../src/server.js');
  const opened = [];
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = createServer({ port, version: 'test', openUrl: (u) => opened.push(u) });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  try {
    const token = /content="([0-9a-f]{64})"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())[1];
    const call = async (method, p, body) => (await fetch(`http://127.0.0.1:${port}${p}`, { method, body: body && JSON.stringify(body), headers: { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-localhub-token': token } })).json();
    const { projects } = await call('POST', '/api/projects', { path: app });
    const view = (await call('GET', '/api/projects')).projects[0];
    assert.equal(view.framework, 'Next.js');
    assert.deepEqual({ cpu: view.usage.cpu, running: view.usage.running }, { cpu: 0, running: false });
    assert.ok(Array.isArray((await call('GET', '/api/system')).history));
    await call('POST', '/api/projects/editor', { id: projects[0].id });
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^vscode:\/\/file\/.*\/my%20app%232$/, 'every folder name is encoded');
    await call('POST', '/api/settings', { editor: 'cursor' });
    await call('POST', '/api/projects/editor', { id: projects[0].id });
    assert.match(opened[1], /^cursor:\/\/file\//);
    // A file of the project at a line; nothing outside the project folder.
    fs.mkdirSync(path.join(app, 'src'));
    fs.writeFileSync(path.join(app, 'src', 'page.tsx'), '');
    await call('POST', '/api/projects/editor', { id: projects[0].id, file: 'src/page.tsx', line: 12, col: 5 });
    assert.match(opened[2], /^cursor:\/\/file\/.*\/my%20app%232\/src\/page\.tsx:12:5$/);
    assert.match((await call('POST', '/api/projects/editor', { id: projects[0].id, file: '../outside.js', line: 1 })).error, /not a file/);
    assert.match((await call('POST', '/api/projects/editor', { id: projects[0].id, file: 'src/missing.ts', line: 1 })).error, /not a file/);
    assert.equal(opened.length, 3);
  } finally {
    await server.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
