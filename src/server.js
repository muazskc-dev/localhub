'use strict';
// HTTP server for the panel. Security model (localhost-only tool that can stop processes):
// - binds 127.0.0.1 only
// - rejects any Host header other than 127.0.0.1:<port> / localhost:<port> (DNS rebinding)
// - state-changing requests need a same-origin Origin header and the per-run token that is
//   embedded in index.html (other sites cannot read it); no CORS headers are ever sent

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const system = require('./system');

const PUBLIC = path.join(__dirname, '..', 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const MAX_BODY = 16 * 1024;

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = type.startsWith('application/json') ? JSON.stringify(body) : body;
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type']).startsWith('application/json')) {
      return reject(new HttpError(415, 'Content-Type must be application/json'));
    }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function toInt(value, min, max, name) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${name}`);
  return n;
}

function createServer({ port, version }) {
  const token = crypto.randomBytes(32).toString('hex');
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...hosts].map((h) => `http://${h}`));

  function checkWrite(req) {
    if (!origins.has(req.headers.origin)) throw new HttpError(403, 'Cross-origin request rejected');
    const given = Buffer.from(String(req.headers['x-localhub-token'] || ''));
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      throw new HttpError(403, 'Missing or invalid token');
    }
  }

  const routes = {
    'GET /api/health': () => ({ ok: true, app: 'localhub', version }),
    'GET /api/ports': async () => ({ ports: await system.listPorts() }),
    'POST /api/kill': async (req) => {
      const body = await readJson(req);
      const targetPort = toInt(body.port, 1, 65535, 'port');
      const pid = toInt(body.pid, 1, 2 ** 31 - 1, 'pid');
      // Re-check right before killing: the pid must still own that port (guards against PID reuse).
      const entry = (await system.listPorts()).find((p) => p.port === targetPort && p.pid === pid);
      if (!entry) throw new HttpError(409, `PID ${pid} is no longer listening on port ${targetPort}`);
      if (entry.protected) throw new HttpError(403, `Refusing to stop PID ${pid}: ${entry.protected}`);
      try {
        return await system.killTree(pid);
      } catch (err) {
        if (err.code === 'PROTECTED') throw new HttpError(403, err.message);
        if (err.code === 'STILL_RUNNING') throw new HttpError(500, err.message);
        throw err;
      }
    },
  };

  async function handle(req, res) {
    if (!hosts.has(req.headers.host)) throw new HttpError(403, 'Invalid Host header');
    const url = new URL(req.url, 'http://127.0.0.1');

    if (req.method === 'GET' && STATIC[url.pathname]) {
      const [file, type] = STATIC[url.pathname];
      let body = await fs.promises.readFile(path.join(PUBLIC, file), 'utf8');
      if (file === 'index.html') body = body.replace('%%TOKEN%%', token);
      return send(res, 200, body, type);
    }

    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw new HttpError(404, 'Not found');
    if (req.method !== 'GET') checkWrite(req);
    send(res, 200, await route(req));
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const known = err instanceof HttpError;
      if (!known) console.error('[localhub]', err);
      if (!res.headersSent) send(res, known ? err.status : 500, { error: known ? err.message : 'Internal error' });
    });
  });
  server.requestTimeout = 30000;
  return server;
}

module.exports = { createServer };
