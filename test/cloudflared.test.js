// Downloading cloudflared: a stand-in for GitHub's release API serves the files.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localhub-cf-'));
process.env.LOCALHUB_CONFIG_DIR = TMP;
const { assetName, installCloudflared, localCloudflared, removeCloudflared, untar } = await import('../src/cloudflared.js');

// A one-file ustar archive, as in Cloudflare's macOS .tgz.
function tar(name, data) {
  const h = Buffer.alloc(512);
  h.write(name, 0);
  h.write('0000755\0', 100);
  h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
  h.write('        ', 148);
  h[156] = 48;
  h.write('ustar\0', 257);
  h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([h, data, Buffer.alloc(Math.ceil(data.length / 512) * 512 - data.length), Buffer.alloc(1024)]);
}

const BINARY = Buffer.from('#!fake cloudflared\n'.repeat(4000));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
let gh;
let base;
const files = {};
let release;
test.before(async () => {
  gh = http.createServer((req, res) => {
    if (req.url === '/release') return res.end(JSON.stringify(release));
    const body = files[req.url];
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { 'content-length': body.length }).end(body);
  });
  await new Promise((r) => gh.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${gh.address().port}`;
});
test.after(() => {
  gh.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

const asset = (name, body, digest = `sha256:${sha(body)}`) => {
  files[`/${name}`] = body;
  return { name, size: body.length, digest, browser_download_url: `${base}/${name}` };
};

test('the right file for each system', () => {
  assert.equal(assetName('win32', 'x64'), 'cloudflared-windows-amd64.exe');
  assert.equal(assetName('win32', 'ia32'), 'cloudflared-windows-386.exe');
  assert.equal(assetName('darwin', 'arm64'), 'cloudflared-darwin-arm64.tgz');
  assert.equal(assetName('linux', 'arm64'), 'cloudflared-linux-arm64');
  assert.equal(assetName('linux', 'x64'), 'cloudflared-linux-amd64');
  assert.equal(assetName('freebsd', 'x64'), null);
  assert.deepEqual(untar(tar('cloudflared', BINARY), 'cloudflared'), BINARY);
  assert.equal(untar(tar('README.md', BINARY), 'cloudflared'), null);
});

test('downloads, checks the SHA-256 and keeps it in the config folder', async () => {
  release = { tag_name: '2026.12.2', assets: [asset('cloudflared-linux-amd64', BINARY)] };
  const seen = [];
  const r = await installCloudflared({ releasesUrl: `${base}/release`, asset: 'cloudflared-linux-amd64', onProgress: (p) => seen.push(p) });
  assert.equal(r.path, localCloudflared());
  assert.equal(r.version, '2026.12.2');
  assert.ok(r.path.startsWith(TMP), 'inside LocalHub\'s folder');
  assert.deepEqual(fs.readFileSync(r.path), BINARY);
  assert.deepEqual(seen.at(-1), { received: BINARY.length, total: BINARY.length });
  if (process.platform !== 'win32') assert.ok(fs.statSync(r.path).mode & 0o100, 'executable');
  removeCloudflared();
  assert.equal(fs.existsSync(r.path), false);
});

test('the macOS archive is unpacked', async () => {
  const tgz = zlib.gzipSync(tar('cloudflared', BINARY));
  release = { tag_name: 'v', assets: [asset('cloudflared-darwin-arm64.tgz', tgz)] };
  const r = await installCloudflared({ releasesUrl: `${base}/release`, asset: 'cloudflared-darwin-arm64.tgz' });
  assert.deepEqual(fs.readFileSync(r.path), BINARY);
  removeCloudflared();
});

test('a file that does not match its SHA-256, or has none, is never used', async () => {
  release = { tag_name: 'v', assets: [asset('cloudflared-linux-amd64', BINARY, `sha256:${'0'.repeat(64)}`)] };
  await assert.rejects(installCloudflared({ releasesUrl: `${base}/release`, asset: 'cloudflared-linux-amd64' }), /does not match its published SHA-256/);
  assert.equal(fs.existsSync(localCloudflared()), false);
  release = { tag_name: 'v', assets: [asset('cloudflared-linux-amd64', BINARY, null)] };
  await assert.rejects(installCloudflared({ releasesUrl: `${base}/release`, asset: 'cloudflared-linux-amd64' }), /has no checked/);
  await assert.rejects(installCloudflared({ releasesUrl: `${base}/missing`, asset: 'cloudflared-linux-amd64' }), /GitHub answered 404/);
  await assert.rejects(installCloudflared({ asset: null }), /publishes no cloudflared/);
  assert.equal(fs.existsSync(localCloudflared()), false);
});

test('server: the Shares page can download it, with the token only', async () => {
  const name = assetName();
  if (!name) return;
  const body = name.endsWith('.tgz') ? zlib.gzipSync(tar('cloudflared', BINARY)) : BINARY;
  release = { tag_name: 'v', assets: [asset(name, body)] };
  process.env.LOCALHUB_CLOUDFLARED_RELEASES = `${base}/release`;
  process.env.LOCALHUB_GATEWAY_PORTS = '0';
  const { createServer } = await import('../src/server.js');
  const net = await import('node:net');
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = createServer({ port, version: 'test' });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  try {
    const token = /content="([0-9a-f]{64})"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())[1];
    const headers = { origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' };
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/cloudflared/install`, { method: 'POST', headers, body: '{}' })).status, 403, 'needs the token');
    const res = await fetch(`http://127.0.0.1:${port}/api/cloudflared/install`, { method: 'POST', headers: { ...headers, 'x-localhub-token': token }, body: '{}' });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(fs.readFileSync(localCloudflared()), BINARY);
    const info = await (await fetch(`http://127.0.0.1:${port}/api/shares`, { headers: { 'x-localhub-token': token } })).json();
    assert.equal(info.canDownload, true);
    assert.equal(info.cloudflared, true);
  } finally {
    await server.shutdown();
    delete process.env.LOCALHUB_CLOUDFLARED_RELEASES;
    removeCloudflared();
  }
});
