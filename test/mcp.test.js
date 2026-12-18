// MCP server: protocol handling with a fake API, and one real stdio session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { handle, callTool, TOOLS } from '../src/mcp.js';

const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };

function fakeApi({ readOnly = false } = {}) {
  const calls = [];
  const ports = [
    { port: 3000, pid: 10, name: 'node', source: 'localhub', exposed: false, addresses: ['127.0.0.1'], project: { name: 'shop', path: '/s' }, run: { script: 'dev' } },
    { port: 5173, pid: 11, name: 'node', source: 'orphan', exposed: true, addresses: ['0.0.0.0'] },
    { port: 135, pid: 4, name: 'svchost.exe', source: 'system', exposed: true, addresses: ['0.0.0.0'], protected: 'protected system process' },
    { port: 5432, pid: 7, name: 'com.docker.backend.exe', source: 'docker', exposed: true, addresses: ['0.0.0.0'], protected: 'Docker', container: { id: 'abc123def456', name: 'db', image: 'postgres' } },
  ];
  const projects = [{ id: 'p1', name: 'shop', path: '/s', pm: 'npm', scripts: { dev: 'vite' }, runs: [] }];
  return {
    calls,
    get: async (url) => (url === '/api/ports' ? { ports } : url === '/api/projects' ? { projects }
      : url === '/api/shares' ? { shares: [{ name: 'shop', url: 'https://a.trycloudflare.com/', kind: 'quick', target: { projectId: 'p1' }, password: 'secret', viewOnly: true, expiresAt: null, stats: { requests: 3 } }] }
      : url === '/api/settings' ? { settings: { agentsReadOnly: readOnly } }
      : url === '/api/failures' ? { failures: [{ projectId: 'p1', project: 'shop', path: '/s', script: 'build', command: 'tsc', exitCode: 2, at: 0, summary: 'error TS2304: Cannot find name', lines: ['a', 'error TS2304: Cannot find name'] }] }
      : { lines: [{ text: '\x1b[32mready\x1b[0m' }] }),
    post: async (url, body) => {
      calls.push([url, body]);
      if (url === '/api/kill') return { tree: [body.pid, 99], forced: false };
      if (url === '/api/run') throw Object.assign(new Error('Port 5173 is in use by node (PID 11)'), { status: 409, body: { conflict: { name: 'node', pid: 11 } } });
      return { ok: true };
    },
  };
}

test('discover, version errors, legacy initialize and unknown methods', async () => {
  const ctx = { version: '1.2.3', getApi: async () => fakeApi() };
  const d = await handle({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: META } }, ctx);
  assert.ok(d.result.supportedVersions.includes('2026-07-28'));
  assert.equal(d.result._meta['io.modelcontextprotocol/serverInfo'].name, 'lochub');
  const bad = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } }, ctx);
  assert.equal(bad.error.code, -32022);
  const init = await handle({ jsonrpc: '2.0', id: 3, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, ctx);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
  assert.equal((await handle({ jsonrpc: '2.0', id: 4, method: 'nope' }, ctx)).error.code, -32601);
  assert.equal((await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'rm_rf' } }, ctx)).error.code, -32602);
  const list = await handle({ jsonrpc: '2.0', id: 6, method: 'tools/list', params: { _meta: META } }, ctx);
  assert.deepEqual(list.result.tools.map((t) => t.name), TOOLS.map((t) => t.name));
});

test('tools: filtering, safe stopping, Docker, conflicts and logs', async () => {
  const api = fakeApi();
  assert.deepEqual((await callTool(api, 'list_ports', {})).ports.map((p) => p.port), [3000, 5173, 5432], 'dev hides system');
  assert.deepEqual((await callTool(api, 'list_ports', { filter: 'exposed' })).ports.map((p) => p.port), [5173, 5432]);

  assert.deepEqual((await callTool(api, 'stop_port', { port: 5173 })).stopped, [{ pid: 11, process: 'node', children: 1, forced: false }]);
  await assert.rejects(callTool(api, 'stop_port', { port: 135 }), /Refusing to stop PID 4/);
  await callTool(api, 'stop_port', { port: 5432 });
  assert.deepEqual(api.calls.at(-1), ['/api/docker/stop', { id: 'abc123def456' }], 'Docker ports stop the container');
  await assert.rejects(callTool(api, 'stop_port', { port: 'x' }), /integer/);

  await assert.rejects(callTool(api, 'run_script', { project: 'SHOP', script: 'dev' }), /force: true/);
  await assert.rejects(callTool(api, 'run_script', { project: 'other', script: 'dev' }), /No project "other". Registered: shop/);
  assert.equal((await callTool(api, 'get_logs', { project: 'shop', script: 'dev' })).output, 'ready', 'colour codes stripped');
});

test('stdio session: only JSON on stdout, real data, exits when stdin closes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lochub-mcp-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['bin/localhub.js', 'mcp', '--port', String(port)], {
    cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, LOCALHUB_CONFIG_DIR: dir, LOCALHUB_GATEWAY_PORTS: '0' },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const send = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: {} } });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_ports', arguments: { filter: 'all' } } });
  child.stdin.end();
  const code = await new Promise((r) => child.on('exit', r));
  assert.equal(code, 0);
  const msgs = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(msgs.map((m) => m.id).sort(), [1, 2, 3]);
  const byId = Object.fromEntries(msgs.map((m) => [m.id, m]));
  assert.deepEqual(byId[2].result.structuredContent, { projects: [] });
  assert.ok(byId[3].result.structuredContent.ports.some((p) => p.port === port && p.source === 'self'), 'sees its own panel server');
});

test('get_failures returns recent failures with their output', async () => {
  const api = fakeApi();
  const { failures } = await callTool(api, 'get_failures', {});
  assert.equal(failures.length, 1);
  assert.equal(failures[0].summary, 'error TS2304: Cannot find name');
  assert.equal(failures[0].output, 'a\nerror TS2304: Cannot find name');
  assert.equal((await callTool(api, 'get_failures', { project: 'shop' })).failures.length, 1);
  await assert.rejects(callTool(api, 'get_failures', { project: 'nope' }), /No project "nope"/);
});

test('list_shares shows shares without their passwords', async () => {
  const { shares } = await callTool(fakeApi(), 'list_shares', {});
  assert.deepEqual(shares, [{ name: 'shop', url: 'https://a.trycloudflare.com/', kind: 'quick', target: { projectId: 'p1' }, password: true, viewOnly: true, expiresAt: null, requests: 3 }]);
});
test('"Agents can only look" turns off every tool that changes something', async () => {
  const api = fakeApi({ readOnly: true });
  assert.equal((await callTool(api, 'list_ports', {})).ports.length, 3, 'looking still works');
  for (const [name, args] of [['stop_port', { port: 5173 }], ['run_script', { project: 'shop', script: 'dev' }], ['stop_script', { project: 'shop', script: 'dev' }], ['start_project', { project: 'shop' }]]) {
    await assert.rejects(callTool(api, name, args), /"Agents can only look" is on/, name);
  }
  assert.deepEqual(api.calls, [], 'nothing was sent');
});

test('run_script waits and reports the URL and first output; restart_script stops first; get_logs filters', async () => {
  const calls = [];
  const runs = [{ script: 'dev', status: 'running' }];
  const api = {
    get: async (url) => (url === '/api/settings' ? { settings: { agentsReadOnly: false } }
      : url === '/api/projects' ? { projects: [{ id: 'p1', name: 'shop', path: '/s', scripts: { dev: 'vite' }, runs }] }
      : { lines: [{ text: 'VITE ready' }, { text: '\x1b[32m➜ Local: http://localhost:5173/\x1b[0m' }, { text: 'error in src/a.ts' }] }),
    post: async (url, body) => {
      calls.push([url, body]);
      if (url === '/api/run') return { run: { pid: 5, status: 'running', script: body.script }, ready: body.script !== 'bad', reason: body.script === 'bad' ? 'it exited with code 1' : null, port: 5173, url: 'http://shop.localhost/' };
      return {};
    },
  };
  const ok = await callTool(api, 'run_script', { project: 'shop', script: 'dev' });
  assert.equal(ok.url, 'http://shop.localhost/');
  assert.equal(ok.state, 'running');
  assert.match(ok.output, /Local: http:\/\/localhost:5173/);
  assert.equal(calls[0][1].wait, true);
  await assert.rejects(callTool(api, 'run_script', { project: 'shop', script: 'bad' }), /did not start: it exited with code 1[\s\S]*VITE ready/);

  calls.length = 0;
  await callTool(api, 'restart_script', { project: 'shop', script: 'dev' });
  assert.deepEqual(calls.map(([u]) => u), ['/api/stop', '/api/run']);

  const logs = await callTool(api, 'get_logs', { project: 'shop', script: 'dev', match: 'ERROR' });
  assert.deepEqual([logs.output, logs.matched], ['error in src/a.ts', 1]);
});

test('a tool call connects again once when LocalHub restarted (new token)', async () => {
  let connects = 0;
  const stale = { get: async () => { throw Object.assign(new Error('Missing or invalid token'), { status: 403 }); }, post: async () => ({}) };
  const getApi = async (fresh) => {
    connects++;
    return fresh ? fakeApi() : stale;
  };
  const res = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_ports', arguments: {} } }, { version: 'x', getApi });
  assert.equal(res.result.isError, undefined, res.result.content?.[0]?.text);
  assert.equal(res.result.structuredContent.ports.length, 3);
  assert.equal(connects, 2);
});
