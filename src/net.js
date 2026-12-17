// HTTP health checks for local ports, and a polite TCP scan of the local network.
// The scan only accepts private address ranges, is capped in size, and runs one at a time.

import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { promises as dns } from 'node:dns';

const DEV_PORTS = [3000, 3001, 3002, 3003, 4000, 4200, 4321, 5000, 5001, 5173, 5174, 5432, 6006, 6379, 8000, 8008, 8080, 8081, 8443, 8888, 9000, 9229, 19000, 19006, 27017];
const MAX_HOSTS = 1024;

// HTTP GET to a local port. `ok` means "answered HTTP", whatever the status code.
function healthCheck(port, { host = '127.0.0.1', timeout = 1500, path = '/' } = {}) {
  const started = Date.now();
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: path || '/', timeout, headers: { 'User-Agent': 'localhub-health' } }, (res) => {
      res.destroy();
      resolve({ ok: true, status: res.statusCode, ms: Date.now() - started });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('no response'), { code: 'TIMEOUT' })));
    req.on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
      const error = err.code === 'TIMEOUT' ? 'no response (timeout)'
        : err.code === 'ECONNREFUSED' ? 'connection refused'
        : err.code === 'HPE_INVALID_CONSTANT' || err.code === 'ECONNRESET' ? 'not an HTTP server' : err.message;
      resolve({ ok: false, error, ms: Date.now() - started });
    });
  });
}

function ipToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}
const intToIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

// RFC 1918 private ranges plus 100.64/10 (CGNAT, used by Tailscale).
function isPrivate(ip) {
  const n = ipToInt(ip);
  if (n == null) return false;
  const inRange = (base, bits) => (n & (~0 << (32 - bits))) >>> 0 === ipToInt(base);
  return inRange('10.0.0.0', 8) || inRange('172.16.0.0', 12) || inRange('192.168.0.0', 16) || inRange('100.64.0.0', 10);
}

// "192.168.1.0/24" or a single IP -> list of host addresses. Throws on anything not private or too big.
function expandCidr(cidr) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(String(cidr || '').trim());
  if (!m) throw new Error('Use an IPv4 address or CIDR range, e.g. 192.168.1.0/24');
  const bits = m[2] === undefined ? 32 : Number(m[2]);
  const ip = ipToInt(m[1]);
  if (ip == null || bits > 32) throw new Error('Invalid address');
  if (2 ** (32 - bits) > MAX_HOSTS) throw new Error(`Range too large: at most ${MAX_HOSTS} addresses (/22)`);
  const base = (ip & (bits === 0 ? 0 : ~0 << (32 - bits))) >>> 0;
  const size = 2 ** (32 - bits);
  const hosts = [];
  for (let i = 0; i < size; i++) {
    if (size > 2 && (i === 0 || i === size - 1)) continue; // network and broadcast addresses
    hosts.push(intToIp(base + i));
  }
  if (!hosts.every(isPrivate)) throw new Error('Only private network ranges can be scanned (10.x, 172.16-31.x, 192.168.x, 100.64-127.x)');
  return hosts;
}

// The /24 networks of this machine's private IPv4 interfaces.
function localNetworks() {
  const out = [];
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal || !isPrivate(a.address)) continue;
      const cidr = `${a.address.split('.').slice(0, 3).join('.')}.0/24`;
      if (!out.some((n) => n.cidr === cidr)) out.push({ cidr, address: a.address, interface: iface });
    }
  }
  return out;
}

function probe(host, port, timeout) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeout, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((r) => { timer = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(timer));
}

// Connect-scan hosts x ports with bounded concurrency. Exposed separately so tests can use 127.0.0.1.
async function scanHosts(hosts, ports, { concurrency = 128, timeout = 500, onProgress = null } = {}) {
  const jobs = hosts.flatMap((host) => ports.map((port) => ({ host, port })));
  const open = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i];
      const isOpen = await probe(job.host, job.port, timeout);
      if (isOpen) open.push(job);
      // `index` is the host's position in `hosts`, so a UI can draw one dot per address.
      onProgress?.({ done: ++done, total: jobs.length, found: open.length, hosts: hosts.length, index: Math.floor(i / ports.length), open: isOpen });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

  const byHost = new Map();
  for (const { host, port } of open) byHost.set(host, [...(byHost.get(host) || []), port].sort((a, b) => a - b));
  const results = [];
  for (const [host, hostPorts] of byHost) {
    const names = await withTimeout(dns.reverse(host).catch(() => null), 800);
    results.push({ host, hostname: names?.[0] || null, ports: hostPorts });
  }
  return results.sort((a, b) => ipToInt(a.host) - ipToInt(b.host));
}

let scanning = false;
/** @typedef {{ done: number, total: number, found: number, hosts: number, index: number, open: boolean }} ScanProgress */
/** @param {{ cidr?: string, ports?: number[], onProgress?: (p: ScanProgress) => void }} [options] */
async function scanNetwork({ cidr, ports, onProgress } = {}) {
  if (scanning) throw Object.assign(new Error('A scan is already running'), { code: 'BUSY' });
  const target = cidr || localNetworks()[0]?.cidr;
  if (!target) throw new Error('No private network interface found; pass a range like 192.168.1.0/24');
  const hosts = expandCidr(target);
  const list = ports?.length ? ports : DEV_PORTS;
  if (list.length > 100 || !list.every((p) => Number.isInteger(p) && p >= 1 && p <= 65535)) throw new Error('Ports must be 1-65535, at most 100');
  scanning = true;
  const started = Date.now();
  try {
    return { cidr: target, ports: list, hosts: await scanHosts(hosts, list, { onProgress }), ms: Date.now() - started };
  } finally {
    scanning = false;
  }
}

export { healthCheck, scanNetwork, scanHosts, expandCidr, isPrivate, localNetworks, DEV_PORTS };
