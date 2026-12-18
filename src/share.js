// Sharing a dev server through Cloudflare Tunnel. cloudflared connects out to Cloudflare, and
// Cloudflare forwards visitors to a "door": a loopback HTTP server that applies the share's rules
// (password, expiry, view only) and forwards to that one dev server, nothing else.
//   quick:  `cloudflared tunnel --url http://127.0.0.1:<door>` per share, address *.trycloudflare.com
//   domain: one `cloudflared tunnel run` (token from the Cloudflare dashboard) for every hostname;
//           the dashboard points each hostname to http://localhost:7708, where one door picks
//           the share by Host.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { localCloudflared } from './cloudflared.js';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { configDir } from './config.js';
import { forward, forwardUpgrade, page, listenLoopback } from './gateway.js';

export const DOMAIN_PORT = 7708;
export const EXPIRY_MINUTES = [15, 60, 480, 1440];
const RECENT = 50;
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const QUICK_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

export class ShareError extends Error {}

// ---------- cloudflared ----------

/** The cloudflared binary: LOCALHUB_CLOUDFLARED (tests), PATH, where winget puts it, then the one LocalHub downloaded. */
export function findCloudflared(env = process.env) {
  if (env.LOCALHUB_CLOUDFLARED) return env.LOCALHUB_CLOUDFLARED;
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  if (process.platform === 'win32') dirs.push(path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared'), path.join(env.ProgramFiles || 'C:\\Program Files', 'cloudflared'));
  else dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  for (const dir of dirs) {
    const file = path.join(dir, exe);
    if (fs.existsSync(file)) return file;
  }
  return fs.existsSync(localCloudflared()) ? localCloudflared() : null;
}

export function installHint(platform = process.platform) {
  if (platform === 'win32') return 'winget install --id Cloudflare.cloudflared';
  if (platform === 'darwin') return 'brew install cloudflared';
  return 'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/';
}

// A .js path (the tests' stand-in) runs with this Node.
function launch(file, args, env) {
  const [cmd, argv] = file.endsWith('.js') ? [process.execPath, [file, ...args]] : [file, args];
  return spawn(cmd, argv, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
}

// Resolves with the first match of `pattern` in the process's output, rejects when it exits first.
function waitFor(child, pattern, ms) {
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => done(new ShareError('cloudflared did not connect within 30 seconds')), ms);
    const onData = (d) => {
      out = (out + d).slice(-20000);
      const m = pattern.exec(out);
      if (m) done(null, m[0]);
    };
    const onExit = (code) => done(new ShareError(`cloudflared stopped (exit ${code}): ${out.trim().split('\n').slice(-3).join(' ').slice(0, 300) || 'no output'}`));
    function done(err, value) {
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.stderr.off('data', onData);
      child.off('exit', onExit);
      err ? reject(err) : resolve(value);
    }
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', onExit);
  });
}

// ---------- the tunnel token (own domain) ----------

const tokenFile = () => path.join(configDir(), 'tunnel-token');
export const hasToken = () => fs.existsSync(tokenFile());
export function saveToken(token) {
  const t = String(token || '').trim();
  if (!/^[A-Za-z0-9+/=_-]{40,4000}$/.test(t)) throw new ShareError('That does not look like a Cloudflare tunnel token (copy it from the tunnel\'s install command)');
  fs.mkdirSync(configDir(), { recursive: true });
  fs.writeFileSync(tokenFile(), t, { mode: 0o600 });
}
export const forgetToken = () => fs.rmSync(tokenFile(), { force: true });
const readToken = () => fs.readFileSync(tokenFile(), 'utf8').trim();

// ---------- doors ----------

/** Basic auth with any user name; compares hashes so the time does not depend on the guess. */
export function checkBasicAuth(header, password) {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(String(header || ''));
  if (!m) return false;
  const given = Buffer.from(m[1], 'base64').toString('utf8');
  const pass = given.slice(given.indexOf(':') + 1);
  const hash = (s) => crypto.createHash('sha256').update(s).digest();
  return given.includes(':') && crypto.timingSafeEqual(hash(pass), hash(password));
}

/**
 * The rules of one share in front of the dev server.
 * @param {any} share
 * @param {(target: any) => Promise<{ port: number, address: string, name: string } | null>} resolve
 */
function door(share, resolve) {
  // Wrong passwords are limited per share (visitors' addresses are never kept): after 30 in a
  // minute every try waits for the minute to end, so a short password cannot be guessed by brute force.
  const misses = { count: 0, since: 0 };
  const gate = (req) => {
    if (share.expiresAt && Date.now() >= share.expiresAt) return [410, 'This share has expired', 'Ask for a new link.'];
    if (share.password) {
      if (Date.now() - misses.since > 60_000) Object.assign(misses, { count: 0, since: Date.now() });
      if (misses.count >= 30) return [429];
      if (!checkBasicAuth(req.headers.authorization, share.password)) {
        if (req.headers.authorization) misses.count++; // a browser's first request has no password yet
        return [401];
      }
    }
    return null;
  };
  async function handleRequest(req, res) {
    const blocked = gate(req);
    if (blocked?.[0] === 429) {
      res.writeHead(429, { 'Retry-After': '60', 'Content-Type': 'text/plain' });
      return res.end('Too many wrong passwords. Try again in a minute.');
    }
    if (blocked?.[0] === 401) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="LocalHub share", charset="UTF-8"', 'Content-Type': 'text/plain' });
      return res.end('This share needs a password.');
    }
    if (blocked) return page(res, blocked[0], blocked[1], blocked[2]);
    if (share.viewOnly && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD, OPTIONS', 'Content-Type': 'text/plain' });
      return res.end('This share is view only.');
    }
    const route = await resolve(share.target).catch(() => null);
    if (!route) return page(res, 502, `${share.name} is not running`, 'The person who shared it has to start it again.');
    if (share.password) delete req.headers.authorization; // the door's password, not the app's
    // Activity without visitors' addresses, and without query strings (they can hold secrets).
    res.on('finish', () => {
      share.stats.requests++;
      share.stats.lastAt = Date.now();
      share.stats.recent.unshift({ t: Date.now(), method: req.method, path: String(req.url).split('?')[0].slice(0, 200), status: res.statusCode });
      share.stats.recent.length = Math.min(share.stats.recent.length, RECENT);
    });
    forward(req, res, { ...route, proto: 'https' });
  }
  async function handleUpgrade(req, socket, head) {
    socket.on('error', () => {});
    const route = !gate(req) && await resolve(share.target).catch(() => null);
    if (!route) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    share.sockets.add(socket);
    socket.on('close', () => share.sockets.delete(socket));
    if (share.password) delete req.headers.authorization;
    forwardUpgrade(req, socket, head, { ...route, proto: 'https' });
  }
  return { handleRequest, handleUpgrade };
}

// ---------- the manager ----------

export class ShareManager {
  /**
   * @param {{ resolve: (target: any) => Promise<any>, onChange?: () => void, cloudflared?: () => string | null, domainPort?: number }} o
   */
  constructor({ resolve, onChange = () => {}, cloudflared = () => findCloudflared(), domainPort = DOMAIN_PORT }) {
    this.resolve = resolve;
    this.onChange = onChange;
    this.cloudflared = cloudflared;
    this.domainPort = domainPort;
    this.shares = new Map();
    this.seq = 0;
    this.domain = null; // { process, servers, ready } shared by every own-domain share
  }

  /**
   * @param {{ kind: 'quick' | 'domain', hostname?: string, target: any, name: string, password?: string | null, viewOnly?: boolean, expiresIn?: number | null }} o
   */
  async start({ kind, hostname, target, name, password = null, viewOnly = false, expiresIn = null }) {
    const bin = this.cloudflared();
    if (!bin) throw new ShareError(`cloudflared is not installed: download it from the Shares page, or install it with: ${installHint()}`);
    if (expiresIn != null && !EXPIRY_MINUTES.includes(expiresIn)) throw new ShareError(`expiresIn must be one of ${EXPIRY_MINUTES.join(', ')} minutes, or none`);
    const share = {
      id: `s${++this.seq}`, kind, name, target, password, viewOnly: !!viewOnly, url: null, hostname: null,
      startedAt: Date.now(), expiresAt: expiresIn ? Date.now() + expiresIn * 60_000 : null,
      stats: { requests: 0, lastAt: null, recent: [] }, sockets: new Set(), process: null, server: null, timer: null,
    };
    if (kind === 'domain') {
      const host = String(hostname || '').toLowerCase().trim();
      if (!HOSTNAME.test(host)) throw new ShareError('hostname must be a domain name such as demo.example.com');
      if ([...this.shares.values()].some((s) => s.hostname === host)) throw new ShareError(`${host} is already shared`);
      if (!hasToken()) throw new ShareError('Add your Cloudflare tunnel token first (Shares page, or lochub tunnel token)');
      share.hostname = host;
      share.url = `https://${host}/`;
      this.shares.set(share.id, share);
      try {
        await this.startDomain(bin);
      } catch (err) {
        this.shares.delete(share.id);
        throw err;
      }
    } else {
      const d = door(share, this.resolve);
      share.server = http.createServer(d.handleRequest);
      share.server.on('upgrade', d.handleUpgrade);
      await new Promise((r) => share.server.listen(0, '127.0.0.1', r));
      share.process = launch(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${share.server.address().port}`]);
      try {
        share.url = `${await waitFor(share.process, QUICK_URL, 30_000)}/`;
      } catch (err) {
        share.process.kill();
        share.server.close();
        throw err;
      }
      share.process.on('exit', () => this.stop(share.id, 'tunnel-exited'));
      this.shares.set(share.id, share);
    }
    if (share.expiresAt) {
      share.timer = setTimeout(() => this.stop(share.id, 'expired'), share.expiresAt - Date.now());
      share.timer.unref?.();
    }
    this.onChange();
    return this.view(share);
  }

  // One cloudflared for all own-domain shares, and one door on the domain port that picks the
  // share by Host. Started with the first such share, stopped with the last.
  async startDomain(bin) {
    if (this.domain) return this.domain.ready;
    const byHost = (req) => [...this.shares.values()].find((s) => s.kind === 'domain' && s.hostname === String(req.headers.host || '').toLowerCase().replace(/:\d+$/, ''));
    const doors = new Map();
    const doorFor = (s) => doors.get(s) ?? doors.set(s, door(s, this.resolve)).get(s);
    const onRequest = (req, res) => {
      const s = byHost(req);
      if (!s) return page(res, 404, 'Not shared', 'Nothing is shared at this address right now.');
      doorFor(s).handleRequest(req, res).catch(() => res.destroy());
    };
    const onUpgrade = (req, socket, head) => {
      const s = byHost(req);
      if (!s) return socket.destroy();
      doorFor(s).handleUpgrade(req, socket, head).catch(() => socket.destroy());
    };
    const servers = await listenLoopback(this.domainPort, onRequest, onUpgrade);
    if (!servers.length) throw new ShareError(`Port ${this.domainPort} is in use; own-domain shares need it`);
    const child = launch(bin, ['tunnel', '--no-autoupdate', 'run'], { TUNNEL_TOKEN: readToken() });
    const domain = { process: child, servers, ready: null };
    this.domain = domain;
    domain.ready = waitFor(child, /Registered tunnel connection/, 30_000).catch((err) => {
      this.stopDomain();
      throw err;
    });
    child.on('exit', () => {
      if (this.domain !== domain) return;
      for (const s of this.shares.values()) if (s.kind === 'domain') this.stop(s.id, 'tunnel-exited');
      this.stopDomain();
    });
    return domain.ready;
  }

  stopDomain() {
    if (!this.domain) return;
    const { process: child, servers } = this.domain;
    this.domain = null;
    child.kill();
    for (const s of servers) {
      s.closeAllConnections?.();
      s.close();
    }
  }

  stop(id, reason = 'stopped') {
    const share = this.shares.get(id);
    if (!share) return false;
    this.shares.delete(id);
    clearTimeout(share.timer);
    for (const socket of share.sockets) socket.destroy();
    if (share.process) {
      share.process.removeAllListeners('exit');
      share.process.kill();
    }
    if (share.server) {
      share.server.closeAllConnections?.();
      share.server.close();
    }
    if (share.kind === 'domain' && ![...this.shares.values()].some((s) => s.kind === 'domain')) this.stopDomain();
    share.endReason = reason;
    this.onChange();
    return true;
  }

  stopAll() {
    for (const id of [...this.shares.keys()]) this.stop(id, 'localhub-exited');
    this.stopDomain();
  }

  list() {
    return [...this.shares.values()].map((s) => this.view(s));
  }

  // What the panel sees; the password is shown so it can be passed on.
  view(s) {
    const { process: _p, server: _s, sockets: _k, timer: _t, ...rest } = s;
    return { ...rest, stats: { ...s.stats, recent: s.stats.recent.slice(0, RECENT) } };
  }
}

export const newPassword = () => crypto.randomBytes(9).toString('base64url');
export const validHostname = (h) => HOSTNAME.test(String(h || '').toLowerCase());
