// Gateway: name.localhost forwarding over HTTP and WebSocket, against fake dev servers.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway, hostName } from '../src/gateway.js';

// A dev server stand-in: answers with the headers it received, and echoes WebSocket bytes.
function devServer(host) {
  const server = http.createServer((req, res) => res.end(JSON.stringify({ url: req.url, headers: req.headers })));
  server.upgraded = new Set();
  server.on('upgrade', (req, socket) => {
    server.upgraded.add(socket);
    socket.on('end', () => server.upgraded.delete(socket)); // the gateway hung up on us
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(d));
  });
  return new Promise((resolve) => {
    server.once('error', () => resolve(null)); // no IPv6 here
    server.listen(0, host, () => resolve(server));
  });
}

function get(port, host, path = '/') {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path, headers: { host }, agent: false }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

function upgrade(port, host) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, agent: false, headers: { host, Connection: 'Upgrade', Upgrade: 'websocket' } });
    req.on('upgrade', (res, socket) => resolve({ status: res.statusCode, socket }));
    req.on('response', (res) => {
      res.resume();
      resolve({ status: res.statusCode, socket: null });
    });
    req.on('error', reject);
    req.end();
  });
}

let gw;
let gwPort;
const servers = [];
let table;

test.before(async () => {
  const v4 = await devServer('127.0.0.1');
  const v6 = await devServer('::1');
  servers.push(v4, v6);
  table = new Map([
    ['shop', { projectId: '1', name: 'shop', port: v4.address().port, address: '127.0.0.1' }],
    ['api', { projectId: '2', name: 'api', port: v6?.address().port ?? null, address: '::1' }],
    ['docs', { projectId: '3', name: 'docs', port: null, address: null }],
  ]);
  const gateway = createGateway({ routes: async () => table, panelUrl: () => 'http://127.0.0.1:7709/' });
  gw = http.createServer((req, res) => gateway.handleRequest(req, res));
  gw.on('upgrade', (req, socket, head) => gateway.handleUpgrade(req, socket, head));
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  gwPort = gw.address().port;
});

test.after(() => {
  for (const s of [gw, ...servers]) {
    s?.closeAllConnections();
    s?.close();
  }
});

test('hostName reads the project name from the Host header', () => {
  assert.equal(hostName('Shop.localhost:7709'), 'shop');
  assert.equal(hostName('shop.localhost'), 'shop');
  assert.equal(hostName('localhost:7709'), null);
  assert.equal(hostName('a.b.localhost'), null);
  assert.equal(hostName('shop.localhost.evil.com'), null);
});

test('forwards to the dev server with Host rewritten and X-Forwarded headers', async () => {
  const res = await get(gwPort, `shop.localhost:${gwPort}`, '/a?b=1');
  assert.equal(res.status, 200);
  const seen = JSON.parse(res.body);
  assert.equal(seen.url, '/a?b=1');
  assert.equal(seen.headers.host, `localhost:${table.get('shop').port}`);
  assert.equal(seen.headers['x-forwarded-host'], `shop.localhost:${gwPort}`);
  assert.equal(seen.headers['x-forwarded-proto'], 'http');
});

test('reaches a dev server that listens on ::1 only', async (t) => {
  if (!servers[1]) return t.skip('no IPv6 loopback');
  const res = await get(gwPort, 'api.localhost');
  assert.equal(res.status, 200);
});

test('unknown names get 404, stopped projects a page that says so', async () => {
  const unknown = await get(gwPort, 'nope.localhost');
  assert.equal(unknown.status, 404);
  const stopped = await get(gwPort, 'docs.localhost');
  assert.equal(stopped.status, 502);
  assert.match(stopped.body, /docs is not running/);
  assert.match(stopped.body, /lochub run/);
});

test('WebSocket upgrades are piped both ways; a stopped project closes the socket', async () => {
  const { status, socket } = await upgrade(gwPort, 'shop.localhost');
  assert.equal(status, 101);
  const echo = await new Promise((resolve) => {
    socket.once('data', (d) => resolve(String(d)));
    socket.write('ping');
  });
  assert.equal(echo, 'ping');
  socket.destroy();
  // The dev server's side must close too, or every page reload would leak a socket.
  const dev = servers[0];
  for (let i = 0; i < 50 && dev.upgraded.size; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(dev.upgraded.size, 0, 'the upstream socket was closed');

  const started = Date.now();
  const stopped = await upgrade(gwPort, 'docs.localhost');
  assert.equal(stopped.status, 502);
  assert.ok(Date.now() - started < 1000);
});
