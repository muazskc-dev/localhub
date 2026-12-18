// Parser and safety-rule tests with captured command output; no processes are touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../src/system.js';

test('parseNetstat keeps listening TCP sockets, ignores localized state text', () => {
  const out = [
    '',
    'Etkin Bağlantılar',
    '  Proto  Yerel Adres          Yabancı Adres        Durum           PID',
    '  TCP    0.0.0.0:3000         0.0.0.0:0            DİNLİYOR        1234',
    '  TCP    [::]:3000            [::]:0               DİNLİYOR        1234',
    '  TCP    127.0.0.1:5173       0.0.0.0:0            LISTENING       42',
    '  TCP    127.0.0.1:50000      127.0.0.1:3000       KURULDU         99',
    '  UDP    0.0.0.0:5353         *:*                                  77',
  ].join('\r\n');
  assert.deepEqual(s.parseNetstat(out), [
    { address: '0.0.0.0', port: 3000, pid: 1234 },
    { address: '::', port: 3000, pid: 1234 },
    { address: '127.0.0.1', port: 5173, pid: 42 },
  ]);
});

test('parseSs handles users list, IPv6 and missing pid', () => {
  const out = [
    'LISTEN 0 511 0.0.0.0:3000 0.0.0.0:* users:(("node",pid=1234,fd=21))',
    'LISTEN 0 511 [::1]:5173 [::]:* users:(("node",pid=42,fd=20),("node",pid=42,fd=22))',
    'LISTEN 0 128 *:22 *:*',
  ].join('\n');
  assert.deepEqual(s.parseSs(out), [
    { address: '0.0.0.0', port: 3000, pid: 1234 },
    { address: '::1', port: 5173, pid: 42 },
    { address: '0.0.0.0', port: 22, pid: null },
  ]);
});

test('parseLsof reads -F pn output', () => {
  const out = 'p1234\nf21\nn*:3000\np42\nf20\nn127.0.0.1:5173\nn[::1]:5173\n';
  assert.deepEqual(s.parseLsof(out), [
    { address: '0.0.0.0', port: 3000, pid: 1234 },
    { address: '127.0.0.1', port: 5173, pid: 42 },
    { address: '::1', port: 5173, pid: 42 },
  ]);
});

test('parseEtime', () => {
  assert.equal(s.parseEtime('05:03'), 303);
  assert.equal(s.parseEtime('02:05:03'), 7503);
  assert.equal(s.parseEtime('1-02:05:03'), 93903);
  assert.equal(s.parseEtime('garbage'), null);
});

test('parsePs uses comm (may contain spaces) for the name', () => {
  const args = '  1     0  1024 1-00:00:00 /sbin/launchd\n 500     1 20480    05:00 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --flag\n';
  const comm = '  1 /sbin/launchd\n 500 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n';
  const procs = s.parsePs(args, comm);
  assert.equal(procs.get(500).name, 'Google Chrome');
  assert.equal(procs.get(500).memory, 20480 * 1024);
  assert.equal(procs.get(500).uptime, 300);
  assert.match(procs.get(500).cmd, /--flag$/);
});

test('descendants ignores children older than their parent (PID reuse)', () => {
  const procs = new Map([
    [10, { pid: 10, ppid: 1, uptime: 100 }],
    [11, { pid: 11, ppid: 10, uptime: 50 }], // real child
    [12, { pid: 12, ppid: 11, uptime: 40 }], // real grandchild
    [13, { pid: 13, ppid: 10, uptime: 9999 }], // older than "parent": pid 10 was reused
  ]);
  assert.deepEqual(s.descendants(10, procs), [10, 11, 12]);
});

test('parseDockerPs reads published TCP ports per container', () => {
  const text = [
    JSON.stringify({ ID: 'abc123def456', Names: 'db', Image: 'postgres:17', Ports: '0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp' }),
    JSON.stringify({ ID: 'fff000fff000', Names: 'cache,alias', Image: 'redis', Ports: '6379/tcp' }),
    JSON.stringify({ ID: '111222333444', Names: 'web', Image: 'nginx', Ports: '0.0.0.0:8080->80/tcp, 0.0.0.0:8443->443/tcp, 0.0.0.0:53->53/udp' }),
    'not json',
  ].join('\n');
  assert.deepEqual(s.parseDockerPs(text), [
    { id: 'abc123def456', name: 'db', image: 'postgres:17', ports: [5432], composeDir: null, service: null },
    { id: 'fff000fff000', name: 'cache', image: 'redis', ports: [], composeDir: null, service: null },
    { id: '111222333444', name: 'web', image: 'nginx', ports: [8080, 8443], composeDir: null, service: null },
  ]);
  assert.ok(s.isDockerProcess('com.docker.backend.exe') && s.isDockerProcess('docker-proxy') && !s.isDockerProcess('node'));
});

test('protectionReason guards system processes and LocalHub itself', () => {
  const procs = new Map([
    [100, { pid: 100, ppid: 1, name: 'svchost.exe' }],
    [200, { pid: 200, ppid: 1, name: 'node.exe' }],
    [process.pid, { pid: process.pid, ppid: 1, name: 'node' }],
  ]);
  assert.match(s.protectionReason(0, procs), /system/);
  assert.match(s.protectionReason(100, procs), /protected/);
  assert.match(s.protectionReason(process.pid, procs), /LocalHub/);
  assert.equal(s.protectionReason(200, procs), null);
});
