// Terminal UI: text fitting and screens rendered from fixed state (no TTY, so no colours).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, width, strip, spread } from '../src/tui/term.js';
import { initialState, frame, visiblePorts, scriptRows, allRuns } from '../src/tui/view.js';

const T = 1_800_000_000_000;

function state() {
  const s = initialState({ version: '9.9.9', url: 'http://127.0.0.1:7709/', owned: true });
  s.system = { cpu: 7, memory: { total: 100, free: 40 } };
  s.ports = [
    { port: 3000, pid: 11, name: 'node', source: 'localhub', project: { name: 'shop', path: '/p/shop' }, uptime: 60, memory: 1 << 26, addresses: ['127.0.0.1'], cmd: 'node dev', run: { script: 'dev' } },
    { port: 5173, pid: 22, name: 'node', source: 'orphan', stale: true, uptime: 90000, memory: null, addresses: ['0.0.0.0'], exposed: true, cmd: 'vite' },
    { port: 5432, pid: 33, name: 'postgres', source: 'service', uptime: 5, memory: 0, addresses: ['::'], exposed: true },
  ];
  s.projects = [
    { id: 'a', name: 'shop', pm: 'pnpm', path: '/p/shop', scripts: { dev: 'next dev', test: 'vitest' }, runs: [
      { key: 'a:dev', projectId: 'a', script: 'dev', status: 'running', startedAt: T - 60_000, logPort: 3000 },
      { key: 'a:test', projectId: 'a', script: 'test', status: 'exited', exitCode: 1, startedAt: T - 120_000 },
    ] },
    { id: 'b', name: '文档', pm: 'npm', path: '/p/docs', needsInstall: 'node_modules is missing', scripts: { dev: 'vite' }, runs: [] },
  ];
  return s;
}

test('fit pads, cuts with an ellipsis and counts wide characters as two cells', () => {
  assert.equal(fit('abc', 5), 'abc  ');
  assert.equal(fit('abc', 5, 'right'), '  abc');
  assert.equal(fit('abcdef', 4), 'abc…');
  assert.equal(width('文档'), 4);
  assert.equal(width(fit('文档站点', 5)), 5);
  assert.equal(strip('\x1b[32mok\x1b[0m'), 'ok');
  assert.equal(spread('a', 'b', 5), 'a   b');
});

test('every screen fills the terminal and never overflows its width', () => {
  for (const W of [40, 79, 140]) {
    for (const tab of ['overview', 'ports', 'projects', 'logs', 'network', 'updates']) {
      const s = state();
      s.tab = tab;
      s.detail = true;
      const lines = frame(s, W, 20, T);
      assert.equal(lines.length, 20, `${tab} @${W}: height`);
      for (const l of lines) assert.ok(width(l) <= W, `${tab} @${W}: "${l}" is ${width(l)} cells`);
    }
  }
});

test('ports screen shows rows, sources and the selected details', () => {
  const s = state();
  s.tab = 'ports';
  s.detail = true;
  const text = frame(s, 120, 20, T).join('\n');
  assert.match(text, /3000 node .* shop .* localhub/);
  assert.match(text, /5173 .* orphan · stale/);
  assert.match(text, /command\s+node dev/);
  assert.match(text, /1\/2 running · cpu 7% · mem 60%/, 'what runs and what the computer does, beside the pages');
  assert.match(text, /▼ LocalHub v9\.9\.9 +● shop :3000 +○ 文档/, 'the logo, then the projects as tabs, running first');
});

test('ports screen flags dev servers reachable from the network', () => {
  const s = state();
  s.tab = 'ports';
  const text = frame(s, 110, 20, T).join('\n');
  assert.match(text, /5173 .* LAN +orphan/, '0.0.0.0 dev server');
  assert.doesNotMatch(text, /5432 .* LAN/, 'services are not flagged');
  s.source = 'lan';
  assert.deepEqual(visiblePorts(s).map((p) => p.port), [5173]);
});

test('port search and source filter', () => {
  const s = state();
  s.filter = 'post';
  assert.deepEqual(visiblePorts(s).map((p) => p.port), [5432]);
  s.filter = '';
  s.source = 'system';
  assert.deepEqual(visiblePorts(s).map((p) => p.port), [5432], 'services count as system');
  s.source = 'orphan';
  assert.deepEqual(visiblePorts(s).map((p) => p.port), [5173]);
});

test('projects screen lists scripts with their state', () => {
  const s = state();
  s.tab = 'projects';
  const text = frame(s, 100, 20, T).join('\n');
  assert.match(text, /● dev .*next dev .*:3000\s+1m/);
  assert.match(text, /✕ test .*exit 1/);
  assert.match(text, /文档 .*node_modules is missing/);
  assert.equal(scriptRows(s).length, 3);
  assert.deepEqual(allRuns(s).map((r) => r.script), ['dev', 'test'], 'running first');
});

test('network screen shows live scan progress with one dot per address', () => {
  const s = state();
  s.tab = 'network';
  s.networks = [{ cidr: '10.0.0.0/24', interface: 'eth0', address: '10.0.0.5' }];
  s.scan = { running: true, cidr: '10.0.0.0/24', startedAt: T - 1500, progress: { done: 50, total: 100, hosts: 10, perHost: 10, found: [2] } };
  const text = frame(s, 80, 20, T).join('\n');
  assert.match(text, /Scanning 10\.0\.0\.0\/24 +1\.5s/);
  assert.match(text, /50% +1 with open ports/);
  assert.match(text, /^│ +••●••····· *│$/m, 'checked, found and pending addresses');
});

test('intro plays until the first ports arrive, then the dashboard shows', () => {
  const s = state();
  s.introAt = T;
  assert.doesNotMatch(frame(s, 80, 20, T + 100).join('\n'), /Ports/);
  assert.match(frame(s, 80, 20, T + 1000).join('\n'), /1 Overview +2 Projects +3 Ports/, 'the panel\'s pages, in its order');
  s.ports = null;
  assert.match(frame(s, 80, 20, T + 1000).join('\n'), /Reading ports/);
});

test('the terminal UI speaks the chosen language and picks one from locale tags', async () => {
  const { setLang, match, t } = await import('../src/tui/i18n.js');
  assert.equal(match('tr_TR.UTF-8'), 'tr');
  assert.equal(match('pt_PT'), 'pt-BR');
  assert.equal(match('zh-Hans-CN'), 'zh-CN');
  assert.equal(match('ja_JP.UTF-8'), 'ja');
  assert.equal(match('de-DE'), null);
  try {
    setLang('tr');
    const st = state();
    st.tab = 'ports';
    const screen = frame(st, 120, 30, T).join('\n');
    assert.match(screen, /Portlar/);
    assert.match(screen, /Genel Bakış +2 Projeler/);
    assert.match(screen, /KAYNAK/);
    setLang('ru');
    assert.equal(t('tui.portCount', { count: 5 }), '5 портов');
    assert.equal(t('tui.portCount', { count: 2 }), '2 порта');
    for (const lang of ['zh-CN', 'ja']) {
      setLang(lang);
      for (const W of [40, 79, 140]) for (const line of frame(state(), W, 24, T)) assert.ok(width(line) <= W, `${lang} ${W}: ${line}`);
    }
    assert.match(frame(state(), 120, 30, T).join('\n'), /ポート/);
  } finally {
    setLang('en');
  }
});

test('projects tab lists suggested projects and how to add them', () => {
  const s = state();
  s.tab = 'projects';
  s.suggestions = [{ path: '/home/me/code/api', name: 'api', port: 4000 }, { path: '/home/me/site', name: 'site', port: null }];
  s.projects[0].url = 'http://shop.localhost/';
  let screen = frame(s, 100, 24, T).join('\n');
  assert.match(screen, /2 suggested projects found · A adds them/);
  assert.match(screen, /shop  http:\/\/shop\.localhost\//, 'registered projects are still listed, with their address');
  s.projects = [];
  screen = frame(s, 100, 24, T).join('\n');
  assert.match(screen, /api\s+running :4000\s+\/home\/me\/code\/api/);
  assert.match(screen, /site\s+\/home\/me\/site/);
  for (const W of [40, 79]) for (const line of frame(s, W, 24, T)) assert.ok(width(line) <= W, `${W}: ${line}`);
});

test('warns when attached to a LocalHub of another version', async () => {
  const s = state();
  assert.doesNotMatch(frame(s, 120, 30, T).join('\n'), /restart it/);
  s.otherVersion = '0.3.0';
  assert.match(frame(s, 120, 30, T).join('\n'), /LocalHub 0\.3\.0 is running here: restart it to use 9\.9\.9/);

  const { otherVersion } = await import('../src/tui/client.js');
  const http = await import('node:http');
  const hub = http.createServer((req, res) => res.end(JSON.stringify({ ok: true, app: 'localhub', version: '0.3.0' })));
  await new Promise((r) => hub.listen(0, '127.0.0.1', r));
  try {
    const { port } = hub.address();
    assert.equal(await otherVersion(port, '0.6.0'), '0.3.0');
    assert.equal(await otherVersion(port, '0.3.0'), null, 'same version: nothing to say');
  } finally {
    hub.close();
  }
});

test('the phone view shows the QR code and the link', async () => {
  const { qrBlocks } = await import('../src/qr.js');
  const s = state();
  s.qr = { text: 'Scan to open http://192.168.1.5:3000/ on a phone on the same network', lines: qrBlocks('http://192.168.1.5:3000/') };
  const screen = frame(s, 100, 30, T);
  assert.ok(screen.some((l) => l.includes('http://192.168.1.5:3000/')));
  assert.ok(screen.filter((l) => l.includes('█')).length >= 10);
});

test('Shares and Settings tabs, pinned ports first, hidden scripts left out', () => {
  const s = state();
  s.ports[2].pinned = true;
  assert.equal(visiblePorts(s)[0].port, 5432, 'pinned first');
  s.projects[0].hiddenScripts = ['test'];
  assert.deepEqual(scriptRows(s).map((r) => r.script), ['dev', 'dev']);

  s.tab = 'shares';
  s.shares = { cloudflared: true, token: false, shares: [{ id: 's1', name: 'shop', url: 'https://quiet-words.trycloudflare.com/', password: 'pw-abc', expiresAt: T + 3600_000, stats: { requests: 3, recent: [{ t: T, method: 'GET', path: '/', status: 200 }] } }] };
  let screen = frame(s, 140, 30, T).join('\n');
  assert.match(screen, /shop\s+https:\/\/quiet-words\.trycloudflare\.com\/\s+pw pw-abc/);
  assert.match(screen, /3 reqs/);
  s.shares = { cloudflared: false, installHint: 'winget install --id Cloudflare.cloudflared', shares: [] };
  assert.match(frame(s, 100, 30, T).join('\n'), /winget install --id Cloudflare\.cloudflared/);

  s.tab = 'settings';
  s.hub = { startAtLogin: false, gatewayPorts: true, staleHours: 24, logLines: 1000, scanPorts: [3000, 5173] };
  screen = frame(s, 100, 30, T).join('\n');
  assert.match(screen, /Use ports 80 and 443 for addresses\s+\[x\] on/);
  assert.match(screen, /3000, 5173/);
  for (const tab of ['shares', 'settings']) {
    s.tab = tab;
    for (const W of [40, 79, 140]) for (const line of frame(s, W, 24, T)) assert.ok(width(line) <= W, `${tab} ${W}: ${line}`);
  }
});

test('forms change values with keys and save them; the palette filters commands', async () => {
  const { formKey, formValues, paletteKey, paletteMatches } = await import('../src/tui/forms.js');
  const form = {
    title: 'Settings for shop', sel: 0, onSave: () => {},
    fields: [
      { key: 'autoStart', label: 'Start with LocalHub', type: 'bool', value: false },
      { key: 'nodeEnv', label: 'NODE_ENV', type: 'choice', value: '', options: [['', 'Not set'], ['development', 'development'], ['production', 'production']] },
      { key: 'port', label: 'Fixed port', type: 'number', value: '' },
    ],
  };
  formKey(form, ' ', { name: 'space' });
  formKey(form, undefined, { name: 'down' });
  formKey(form, undefined, { name: 'right' });
  formKey(form, undefined, { name: 'right' });
  formKey(form, undefined, { name: 'down' });
  assert.deepEqual(formKey(form, undefined, { name: 'return' }), { prompt: form.fields[2] }, 'text fields ask with a prompt');
  assert.deepEqual(formValues(form), { autoStart: true, nodeEnv: 'production', port: '' });
  assert.equal(formKey(form, 's', { name: 's' }), 'save');
  assert.equal(formKey(form, undefined, { name: 'escape' }), 'cancel');

  const s = state();
  s.form = form;
  assert.match(frame(s, 80, 24, T).join('\n'), /Start with LocalHub\s+\[x\] on/);

  const ran = [];
  const p = { query: '', sel: 0, commands: [{ label: 'Run dev in shop', group: 'shop', run: () => ran.push('dev') }, { label: 'Go to Shares', group: 'Go to', run: () => ran.push('shares') }] };
  for (const ch of 'shar') paletteKey(p, ch, { name: ch });
  assert.deepEqual(paletteMatches(p).map((c) => c.label), ['Go to Shares']);
  const r = paletteKey(p, undefined, { name: 'return' });
  r.run();
  assert.deepEqual(ran, ['shares']);
  s.form = null;
  s.palette = { query: 'dev', sel: 0, commands: p.commands };
  assert.match(frame(s, 80, 24, T).join('\n'), /: dev/);
});
