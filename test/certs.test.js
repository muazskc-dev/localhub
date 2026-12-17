// Certificates: the authority, per-name certificates and a real TLS handshake with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';
import { buildCert, createCa, issue, tlsOptions } from '../src/certs.js';
import { int, flags, seq, oid, octets, implicit } from '../src/der.js';

const ca = createCa();

function handshake(options, servername) {
  return new Promise((resolve) => {
    const server = https.createServer(options, (req, res) => res.end('secure'));
    server.listen(0, '127.0.0.1', () => {
      const socket = tls.connect({ host: '127.0.0.1', port: server.address().port, servername, ca: ca.cert }, () => {
        resolve({ ok: socket.authorized, error: null });
        socket.end();
        server.close();
      });
      socket.on('error', (err) => {
        resolve({ ok: false, error: err.message });
        server.close();
      });
    });
  });
}

test('DER helpers encode integers and bit flags as X.509 needs', () => {
  assert.equal(int(0).toString('hex'), '020100');
  assert.equal(int(Buffer.from([0x80])).toString('hex'), '02020080', 'a leading zero keeps it positive');
  assert.equal(flags(5, 6).toString('hex'), '03020106', 'keyCertSign + cRLSign');
  assert.equal(flags(0).toString('hex'), '03020780', 'digitalSignature');
});

test('the authority is a CA, signed by itself', () => {
  const x = new crypto.X509Certificate(ca.cert);
  assert.equal(x.ca, true);
  assert.equal(x.issuer, x.subject);
  assert.ok(x.verify(x.publicKey));
  assert.match(x.subject, /CN=LocalHub development CA/);
});

test('a name certificate is valid for its name only and signed by the authority', () => {
  const leaf = new crypto.X509Certificate(issue(ca, 'storefront.localhost').cert);
  assert.equal(leaf.ca, false);
  assert.ok(leaf.verify(new crypto.X509Certificate(ca.cert).publicKey));
  assert.equal(leaf.checkHost('storefront.localhost'), 'storefront.localhost');
  assert.equal(leaf.checkHost('example.com'), undefined);
  assert.throws(() => issue(ca, 'example.com'), /Only names under localhost/);
  assert.throws(() => issue(ca, 'localhost.evil.com'), /Only names under localhost/);
});

test('TLS: names under localhost are trusted with only this authority', async () => {
  assert.deepEqual(await handshake(tlsOptions(ca), 'shop.localhost'), { ok: true, error: null });
});

test('TLS: the name constraint stops the authority from vouching for a real website', async () => {
  // Sign a certificate for example.com directly, skipping issue()'s own check.
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const caName = /CN=([^\n]+)/.exec(new crypto.X509Certificate(ca.cert).subject)[1];
  const forged = buildCert({ subject: 'example.com', issuer: caName, publicKey, signingKey: crypto.createPrivateKey(ca.key), days: 30,
    // A correct subjectAltName, so the only thing wrong is the name constraint.
    extensions: [seq(oid('2.5.29.17'), octets(seq(implicit(2, Buffer.from('example.com')))))] });
  const result = await handshake({ cert: forged, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }, 'example.com');
  assert.equal(result.ok, false);
  assert.match(result.error, /subtree|constraint/i);
});

test('the panel port answers both HTTP and HTTPS, and addresses use https once trusted', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const http = await import('node:http');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-tls-'));
  const env = { dir: process.env.LOCALHUB_CONFIG_DIR, ports: process.env.LOCALHUB_GATEWAY_PORTS };
  process.env.LOCALHUB_CONFIG_DIR = dir;
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  fs.mkdirSync(path.join(dir, 'certs'));
  fs.writeFileSync(path.join(dir, 'certs', 'ca.crt'), ca.cert);
  fs.writeFileSync(path.join(dir, 'certs', 'ca.key'), ca.key);
  fs.writeFileSync(path.join(dir, 'certs', 'trusted'), 'test');
  const app = path.join(dir, 'app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'app', scripts: {} }));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ version: 1, projects: [{ id: 'p1', path: app, name: 'app' }], labels: {} }));

  const { createServer } = await import('../src/server.js');
  const server = createServer({ port: 0, version: 'test', gateway: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    process.env.LOCALHUB_CONFIG_DIR = env.dir;
    if (env.ports === undefined) delete process.env.LOCALHUB_GATEWAY_PORTS;
    else process.env.LOCALHUB_GATEWAY_PORTS = env.ports;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { port } = server.address();
  const get = (mod, host, extra = {}) => new Promise((resolve, reject) => {
    mod.get({ host: '127.0.0.1', port, path: '/api/health', agent: false, headers: { host }, ...extra }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
  // The server was created with port 0, so its allowed Host is "localhub.localhost:0": use the bare alias.
  assert.equal((await get(https, 'localhub.localhost', { servername: 'localhub.localhost', ca: ca.cert })).status, 200, 'HTTPS on the panel port');
  assert.equal((await get(http, 'localhub.localhost')).status, 200, 'plain HTTP on the same port');
  const projects = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/api/projects', agent: false, headers: { host: 'localhub.localhost' } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve(JSON.parse(body).projects));
    }).on('error', reject);
  });
  assert.equal(projects[0].url, 'https://app.localhost:0/');
});
