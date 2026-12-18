// Unit tests for project inspection, port insights and network helpers. Uses temp folders
// and 127.0.0.1 fixtures only; never touches real projects or the real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as projects from '../src/projects.js';
import * as insights from '../src/insights.js';
import * as net from '../src/net.js';
import { LOCALES } from '../src/server.js';
import * as config from '../src/config.js';

const IS_WIN = process.platform === 'win32';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function makeProject(rel, pkg, files = {}) {
  const dir = path.join(tmp, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));
  for (const [f, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), content);
  }
  return dir;
}

test('inspect detects package manager, filters unsafe script names', () => {
  const dir = makeProject('pm-pnpm', { name: 'web', scripts: { dev: 'vite', 'build:prod': 'vite build', 'x & calc': 'evil' } }, { 'pnpm-lock.yaml': '' });
  const info = projects.inspect(dir);
  assert.equal(info.name, 'web');
  assert.equal(info.pm, 'pnpm');
  assert.deepEqual(Object.keys(info.scripts), ['dev', 'build:prod']);

  const declared = makeProject('pm-declared', { packageManager: 'yarn@4.1.0' }, { 'package-lock.json': '{}' });
  assert.equal(projects.inspect(declared).pm, 'yarn');
  assert.equal(projects.inspect(makeProject('pm-none', {})).pm, 'npm');
});

test('inspect reports when install is needed', () => {
  const missing = makeProject('inst-missing', { dependencies: { a: '1' } });
  assert.match(projects.inspect(missing).needsInstall, /node_modules is missing/);

  const fresh = makeProject('inst-fresh', { dependencies: { a: '1' } }, { 'package-lock.json': '{}', 'node_modules/.package-lock.json': '{}' });
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(fresh, 'package-lock.json'), old, old);
  assert.equal(projects.inspect(fresh).needsInstall, null);

  fs.utimesSync(path.join(fresh, 'node_modules', '.package-lock.json'), new Date(Date.now() - 120000), new Date(Date.now() - 120000));
  assert.match(projects.inspect(fresh).needsInstall, /lockfile changed/);

  assert.equal(projects.inspect(makeProject('inst-nodeps', { scripts: { dev: 'x' } })).needsInstall, null);
});

test('scanRoot finds projects two levels deep, skips node_modules and nested projects', () => {
  const root = path.join(tmp, 'scan');
  const a = makeProject('scan/app-a', {}, { 'node_modules/dep/package.json': '{}', 'packages/inner/package.json': '{}' });
  const b = makeProject('scan/org/app-b', {});
  makeProject('scan/.hidden/app-c', {});
  makeProject('scan/deep/er/app-d', {}); // three levels: not found
  assert.deepEqual(projects.scanRoot(root).sort(), [a, b].sort());
});

test('normalizePath trims quotes and expands ~', () => {
  assert.equal(projects.normalizePath(`"${tmp}"`), path.resolve(tmp));
  assert.equal(projects.normalizePath('~'), os.homedir());
  assert.equal(projects.normalizePath('   '), null);
});

test('findProjectRoot walks up and skips node_modules', () => {
  const dir = makeProject('root-find', { name: 'app' }, { 'node_modules/vite/package.json': '{}', 'node_modules/vite/bin/vite.js': '' });
  assert.equal(projects.findProjectRoot(path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js')), dir);
  assert.equal(projects.findProjectRoot(path.join(dir, 'src', 'server.js')), dir);
});

test('insights: project from command line, sources, orphan and stale flags', () => {
  const dir = makeProject('insight-app', { name: 'insight-app' }, { 'node_modules/next/dist/server.js': '' });
  const entry = (extra) => ({ port: 3000, pid: 50, ppid: 40, name: IS_WIN ? 'node.exe' : 'node', addresses: ['127.0.0.1'], uptime: 100, protected: null, ...extra });
  const cmd = `node "${path.join(dir, 'node_modules', 'next', 'dist', 'server.js')}"`;
  const parent = { pid: 40, ppid: 1, name: 'cmd', uptime: 200 };

  // started by LocalHub: pid 50 is inside the tree of run pid 40
  let [p] = insights.annotate([entry({ cmd })], { procs: new Map([[40, parent], [50, { pid: 50, ppid: 40, uptime: 100 }]]), runs: [{ pid: 40, projectId: 'x', script: 'dev' }], projects: [{ id: 'x', name: 'mine', path: dir }], labels: { 3000: 'web' } });
  assert.equal(p.source, 'localhub');
  assert.equal(p.project.name, 'mine');
  assert.equal(p.label, 'web');

  // external, project inferred from command line
  [p] = insights.annotate([entry({ cmd })], { procs: new Map([[40, parent]]), runs: [], projects: [], labels: {} });
  assert.equal(p.source, 'external');
  assert.equal(p.project.name, 'insight-app');

  // orphan: parent gone (Windows) / re-parented to 1 (POSIX); stale after a day
  const orphan = IS_WIN ? entry({ cmd, uptime: 90000 }) : entry({ cmd, ppid: 1, uptime: 90000 });
  [p] = insights.annotate([orphan], { procs: new Map(), runs: [], projects: [], labels: {} });
  assert.equal(p.source, 'orphan');
  assert.equal(p.stale, true);

  // non-dev process is never called orphan
  [p] = insights.annotate([entry({ name: 'Spotify.exe', cmd: 'Spotify.exe', ppid: 1 })], { procs: new Map(), runs: [], projects: [], labels: {} });
  assert.equal(p.source, 'external');
});

test('insights: network exposure and Docker containers', () => {
  const ctx = { procs: new Map(), runs: [], projects: [], labels: {} };
  const port = (addresses, extra) => insights.annotate([{ port: 5432, pid: 9, ppid: 1, name: 'node', addresses, uptime: 5, protected: null, ...extra }], ctx)[0];
  assert.equal(port(['127.0.0.1', '::1']).exposed, false, 'loopback only');
  assert.equal(port(['0.0.0.0']).exposed, true);
  assert.equal(port(['::']).exposed, true);
  assert.equal(port(['192.168.1.20']).exposed, true);

  const containers = [{ id: 'abc123def456', name: 'db', image: 'postgres:17', ports: [5432] }];
  const [p] = insights.annotate([{ port: 5432, pid: 7, ppid: 1, name: 'com.docker.backend.exe', addresses: ['0.0.0.0'], uptime: 5, protected: 'Docker: stop the container instead' }], { ...ctx, containers });
  assert.equal(p.source, 'docker');
  assert.deepEqual(p.container, { id: 'abc123def456', name: 'db', image: 'postgres:17' });
  assert.equal(port(['0.0.0.0']).container, null, 'only Docker processes get a container');
});

test('isPrivate and expandCidr only allow private ranges of limited size', () => {
  for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.10', '100.100.1.1']) assert.ok(net.isPrivate(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '127.0.0.1', '1.1.1.1', '192.169.0.1', 'abc']) assert.ok(!net.isPrivate(ip), ip);
  assert.equal(net.expandCidr('192.168.1.0/24').length, 254);
  assert.deepEqual(net.expandCidr('192.168.1.7'), ['192.168.1.7']);
  assert.throws(() => net.expandCidr('8.8.8.0/24'), /private/);
  assert.throws(() => net.expandCidr('10.0.0.0/8'), /too large/);
  assert.throws(() => net.expandCidr('192.168.1.0/24; rm -rf'), /IPv4/);
});

test('scanHosts and healthCheck against local fixtures', async () => {
  const ok = http.createServer((q, s) => s.end('hi')).listen(0, '127.0.0.1');
  const stuck = http.createServer(() => {}).listen(0, '127.0.0.1');
  await Promise.all([ok, stuck].map((s) => new Promise((r) => s.once('listening', r))));
  const closed = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  try {
    const [okPort, stuckPort] = [ok.address().port, stuck.address().port];
    const progress = [];
    const res = await net.scanHosts(['127.0.0.1'], [okPort, stuckPort, closed], { onProgress: (p) => progress.push(p) });
    assert.deepEqual(res.map((h) => h.ports), [[okPort, stuckPort].sort((a, b) => a - b)]);
    assert.equal(progress.length, 3, 'one progress report per probe');
    assert.deepEqual(progress.at(-1), { done: 3, total: 3, found: 2, hosts: 1, index: 0, open: progress.at(-1).open });
    assert.equal(progress.filter((p) => p.open).length, 2);

    assert.deepEqual((({ ok: o, status }) => ({ o, status }))(await net.healthCheck(okPort)), { o: true, status: 200 });
    assert.match((await net.healthCheck(stuckPort, { timeout: 500 })).error, /timeout/);
    assert.match((await net.healthCheck(closed)).error, /refused/);
  } finally {
    stuck.closeAllConnections();
    ok.close();
    stuck.close();
  }
});

test('every locale has the English keys, plural forms and placeholders', () => {
  const dir = path.join(import.meta.dirname, '..', 'public', 'locales');
  const read = (l) => JSON.parse(fs.readFileSync(path.join(dir, `${l}.json`), 'utf8'));
  const en = read('en');
  const placeholders = (v) => [...new Set(Object.values(typeof v === 'object' ? v : { v }).join(' ').match(/\{\w+\}/g) || [])].sort();
  for (const lang of LOCALES) {
    const dict = read(lang);
    assert.deepEqual(Object.keys(dict).sort(), Object.keys(en).sort(), `${lang}: keys differ from en`);
    for (const [k, v] of Object.entries(dict)) {
      assert.equal(typeof v, typeof en[k], `${lang} ${k}: plural object vs string`);
      if (typeof v === 'object') assert.ok(v.other, `${lang} ${k}: needs an "other" form`);
      // Every placeholder must be one English uses (a translation may leave {count} out of a form).
      for (const p of placeholders(v)) assert.ok(placeholders(en[k]).includes(p), `${lang} ${k}: unknown ${p}`);
    }
  }
});

test('config: versioned, keeps unknown fields, backs up an unreadable file', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-config-'));
  const before = process.env.LOCALHUB_CONFIG_DIR;
  process.env.LOCALHUB_CONFIG_DIR = dir;
  t.after(() => {
    if (before === undefined) delete process.env.LOCALHUB_CONFIG_DIR;
    else process.env.LOCALHUB_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'config.json');
  const silent = t.mock.method(console, 'error', () => {});

  assert.deepEqual(config.load(), { version: 1, projects: [], labels: {} }, 'no file');

  // A file from 0.x has no version; one from a newer LocalHub may have fields this one does not know.
  fs.writeFileSync(file, JSON.stringify({ projects: [{ id: 'a', path: '/a' }], labels: { 3000: 'api' }, groups: [1] }));
  const loaded = config.load();
  assert.equal(loaded.version, 1);
  config.save(loaded);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).groups, [1], 'unknown fields survive a save');

  fs.writeFileSync(file, '{ broken');
  assert.deepEqual(config.load().projects, []);
  const backups = fs.readdirSync(dir).filter((f) => f.startsWith('config.json.unreadable-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), '{ broken');
  assert.equal(silent.mock.callCount(), 1);
});

test('docs/INTERFACES.md matches the real port objects and MCP tools', async () => {
  const doc = fs.readFileSync(path.join(import.meta.dirname, '..', 'docs', 'INTERFACES.md'), 'utf8');
  const section = (title) => doc.split(`## ${title}`)[1].split('\n## ')[0];
  const fields = (title) => [...section(title).matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]).sort();

  const server = (await import('node:net')).createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { listPorts } = await import('../src/system.js');
    const raw = (await listPorts()).filter((p) => p.port === server.address().port);
    assert.equal(raw.length, 1, 'the test server is listed');
    const [p] = insights.annotate(raw, { procs: new Map(), runs: [], projects: [], labels: {} });
    assert.deepEqual(Object.keys(p).sort(), fields('Port object'));
  } finally {
    server.close();
  }

  const { TOOLS } = await import('../src/mcp.js');
  const documented = Object.fromEntries([...section('MCP tools').matchAll(/^\| `(\w+)` \| (.*) \|$/gm)].map((m) => [m[1], [...m[2].matchAll(/`(\w+)`/g)].map((a) => a[1])]));
  assert.deepEqual(TOOLS.map((t) => t.name).sort(), Object.keys(documented).sort());
  for (const t of TOOLS) {
    for (const arg of Object.keys(t.inputSchema.properties)) assert.ok(documented[t.name].includes(arg), `${t.name}: ${arg} is documented`);
  }
});

test('discover finds projects in the usual code folders and skips app data', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const make = (...parts) => {
    const dir = path.join(home, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: parts.at(-1) }));
    return dir;
  };
  const inHome = make('site');
  const inCode = make('code', 'api');
  const deep = make('Downloads', 'work', 'shop');
  const known = make('dev', 'known');
  make('AppData', 'Roaming', 'tool');
  make('code', 'node_modules', 'lib');
  const names = projects.discover({ home, exclude: [known] }).map((f) => f.path).sort();
  assert.deepEqual(names, [inHome, inCode, deep].sort());
});

test('lochub run: picks the main script and reads "port in use" errors', async () => {
  const { pickScript, portInUse } = await import('../src/run.js');
  assert.equal(pickScript({ build: 'x', start: 'y', dev: 'z' }), 'dev');
  assert.equal(pickScript({ build: 'x', preview: 'y' }), 'preview');
  assert.equal(pickScript({ build: 'x' }, 'build'), 'build');
  assert.equal(pickScript({}, 'install'), 'install');
  assert.throws(() => pickScript({ build: 'x' }), /name one.*build/);
  assert.throws(() => pickScript({ build: 'x' }, 'dev'), /no "dev" task/);

  assert.equal(portInUse('Error: listen EADDRINUSE: address already in use :::3000'), 3000);
  assert.equal(portInUse('\x1b[31mError: listen EADDRINUSE: address already in use 127.0.0.1:5173\x1b[39m'), 5173);
  assert.equal(portInUse('error: Port 5173 is already in use'), 5173);
  assert.equal(portInUse('Address already in use - bind(2) for "127.0.0.1" port 3000 (Errno::EADDRINUSE)'), 3000);
  assert.equal(portInUse("  code: 'EADDRINUSE',"), null);
  assert.equal(portInUse('ready on http://localhost:3000/'), null);
});

test('samePath follows links, so a project reached through a symlink is not added twice', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-link-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'app');
  const link = path.join(dir, 'link');
  fs.mkdirSync(target);
  fs.symlinkSync(target, link, 'junction'); // a junction needs no admin rights on Windows
  assert.ok(projects.samePath(target, link));
  assert.ok(projects.samePath(target, path.join(target, '.')));
  assert.ok(!projects.samePath(target, dir));
});

test('names: slugify, unique hosts, routing', async () => {
  const { slugify, assignHosts, routeTable } = await import('../src/names.js');
  assert.equal(slugify('@acme/Web App'), 'web-app');
  assert.equal(slugify('---'), 'app');
  assert.equal(slugify('x'.repeat(80)).length, 63);

  const list = [
    { id: '1', name: 'web', path: path.join('a', 'web') },
    { id: '2', name: 'web', path: path.join('b', 'web') },
    { id: '3', name: 'web', path: path.join('b', 'web') },
    { id: '4', name: 'shop', path: 'shop', host: 'store' },
    { id: '5', name: 'LocalHub', path: path.join('x', 'lh') },
  ];
  assert.equal(assignHosts(list), true);
  assert.deepEqual(list.map((p) => p.host), ['web', 'web-b', 'web-2', 'store', 'localhub-x']);
  assert.equal(assignHosts(list), false, 'stable once assigned');

  const ports = [
    { port: 5173, source: 'localhub', run: { projectId: '1' }, project: null, addresses: ['::1'] },
    { port: 3000, source: 'external', run: null, project: { id: '2' }, addresses: ['0.0.0.0'] },
    { port: 3001, source: 'external', run: null, project: { id: '2' }, addresses: ['127.0.0.1'] },
    { port: 5432, source: 'service', run: null, project: { id: '4' }, addresses: ['127.0.0.1'] },
  ];
  list[1].lastPort = 3001;
  const table = routeTable(ports, list);
  assert.deepEqual(table.get('web'), { projectId: '1', name: 'web', port: 5173, address: '::1' });
  assert.equal(table.get('web-b').port, 3001, 'the port used last wins');
  assert.equal(table.get('web-b').address, '127.0.0.1');
  assert.equal(table.get('store').port, null, 'services are not dev servers');
});

test('QR: Reed-Solomon, format bits and layout follow the standard', async () => {
  const { ecCodewords, formatBits, qr, qrSvg, qrBlocks } = await import('../src/qr.js');
  // ISO/IEC 18004 worked example (1-M, "HELLO WORLD").
  assert.deepEqual(ecCodewords([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // Format strings for level M, masks 0-7, from the standard's table.
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((m) => formatBits(m).toString(2).padStart(15, '0')), [
    '101010000010010', '101000100100101', '101111001111100', '101101101001011',
    '100010111111001', '100000011001110', '100111110010111', '100101010100000',
  ]);
  const grid = qr('http://192.168.1.10:5173/');
  assert.equal(grid.length, 25, 'version 2');
  const finderAt = (r, c) => [0, 6].every((d) => grid[r][c + d] && grid[r + d][c]) && grid[r + 3][c + 3] && !grid[r + 1][c + 1];
  assert.ok(finderAt(0, 0) && finderAt(0, 18) && finderAt(18, 0), 'finder patterns in three corners');
  assert.equal(qr('http://192.168.100.200:65535/' + 'x'.repeat(150)).length, 4 * 9 + 17, 'longer text, larger version');
  assert.throws(() => qr('x'.repeat(300)), /too long/);
  assert.match(qrSvg('http://10.0.0.2:3000/'), /^<svg [^>]*viewBox="0 0 33 33"/, '21 bytes need version 2: 25 modules + quiet zone');
  assert.equal(qrBlocks('http://10.0.0.2:3000/').length, 15, '25 modules + quiet zone, two rows per line');
});

test('failures: the error line, nothing for a clean exit or a stop, a prompt for AI', async () => {
  const { summarize, Failures } = await import('../src/failures.js');
  const out = (text, stream = 'out') => ({ stream, text });
  assert.equal(summarize([
    out('$ npm run dev', 'system'), out('node:events:497', 'err'), out("      throw er; // Unhandled 'error' event", 'err'),
    out('Error: listen EADDRINUSE: address already in use :::5199', 'err'), out('    at Server.setupListenHandle (node:net:1)', 'err'),
  ]), 'Error: listen EADDRINUSE: address already in use :::5199');
  assert.equal(summarize([out('\x1b[31msrc/a.ts(3,1): error TS2304: Cannot find name x\x1b[0m')]), 'src/a.ts(3,1): error TS2304: Cannot find name x');
  assert.equal(summarize([out('compiling'), out('bye', 'err')]), 'bye', 'falls back to the last line on stderr');

  const list = new Failures();
  const run = { projectId: 'p', script: 'dev', status: 'exited' };
  const project = { name: 'shop', path: '/s' };
  assert.equal(list.add({ ...run, exitCode: 0 }, project, 'vite', []), null);
  assert.equal(list.add({ ...run, exitCode: 1, stopped: true }, project, 'vite', []), null);
  assert.equal(list.add({ ...run, status: 'running', exitCode: null }, project, 'vite', []), null);
  const f = list.add({ ...run, exitCode: 3 }, project, 'vite', Array.from({ length: 80 }, (_, i) => out(i === 79 ? 'Error: boom' : `line ${i}`)));
  assert.equal(f.summary, 'Error: boom');
  assert.equal(f.lines.length, 60);
  assert.match(f.prompt, /Command: `vite`/);
  assert.match(f.prompt, /Exit code: 3/);
  assert.match(f.prompt, /```\nline 20\n/);
  for (let i = 0; i < 25; i++) list.add({ ...run, exitCode: 1 }, project, 'vite', []);
  assert.equal(list.list.length, 20, 'keeps the last 20');
});

test('failures: npm echoing the command is not the error', async () => {
  const { summarize } = await import('../src/failures.js');
  assert.equal(summarize([
    { stream: 'out', text: '> app@1.0.0 dev' },
    { stream: 'out', text: `> node -e "console.error('boom')"` },
    { stream: 'out', text: 'working' },
    { stream: 'err', text: 'boom' },
  ]), 'boom');
});

test('start at sign-in writes the right entry for each system, in a temp home', async () => {
  const { autostartFile, setAutostart, isAutostart } = await import('../src/autostart.js');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-autostart-'));
  try {
    const opts = { node: 'C:\\Program Files\\nodejs\\node.exe', script: 'C:\\npm\\lochub\\bin\\localhub.js', home, env: { APPDATA: path.join(home, 'Roaming') } };
    const win = autostartFile('win32', opts);
    assert.match(win.path, /Startup[\\/]LocalHub\.vbs$/);
    assert.match(win.content, /Run """C:\\Program Files\\nodejs\\node\.exe"" ""C:\\npm\\lochub\\bin\\localhub\.js"" --web --no-open", 0, False/);
    const mac = autostartFile('darwin', { ...opts, node: '/usr/bin/node', script: '/a&b/localhub.js' });
    assert.match(mac.path, /LaunchAgents[\\/]dev\.localhub\.plist$/);
    assert.match(mac.content, /<string>\/a&amp;b\/localhub\.js<\/string>/);
    assert.match(autostartFile('linux', { ...opts, env: {} }).content, /^Exec=".+" ".+" --web --no-open$/m);

    assert.equal(isAutostart(opts), false);
    assert.equal(setAutostart(true, opts).enabled, true);
    assert.equal(isAutostart(opts), true);
    assert.equal(setAutostart(true, { ...opts, script: 'C:\\Users\\x\\AppData\\Local\\npm-cache\\_npx\\1\\localhub.js' }).temporary, true, 'warns about npx');
    setAutostart(false, opts);
    assert.equal(isAutostart(opts), false);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('every panel module parses (a syntax error would blank the whole panel)', async () => {
  const { execFileSync } = await import('node:child_process');
  const pub = path.join(import.meta.dirname, '..', 'public');
  const files = ['app.js', 'i18n.js', 'theme.js', ...fs.readdirSync(path.join(pub, 'js')).map((f) => `js/${f}`)];
  for (const f of files) execFileSync(process.execPath, ['--check', path.join(pub, f)], { stdio: 'pipe' });
});

test('install: the commands start on macOS and Linux (LF line endings, a node shebang) and old Node gets a clear message', () => {
  const root = path.join(import.meta.dirname, '..');
  const bin = fs.readFileSync(path.join(root, 'bin', 'localhub.js'), 'utf8');
  assert.ok(bin.startsWith('#!/usr/bin/env node\n'), 'a CRLF shebang fails with "env: node\\r: No such file"');
  assert.match(bin, /major < 22/);
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const f of ['bin', 'src', 'public'].flatMap((d) => files(path.join(root, d))).filter((f) => /\.(js|json|css|html|svg)$/.test(f))) {
    assert.ok(!fs.readFileSync(f, 'utf8').includes('\r\n'), `${path.relative(root, f)} has CRLF line endings`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], 'no runtime dependencies');
  assert.ok(!pkg.scripts?.install && !pkg.scripts?.postinstall && !pkg.scripts?.preinstall, 'nothing runs while installing');
});
