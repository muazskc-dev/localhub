// Downloads cloudflared (Cloudflare's tunnel program) for sharing, when it is not installed.
// It comes from Cloudflare's own GitHub releases, is checked against the SHA-256 that GitHub
// publishes for the file, and goes into LocalHub's config folder: no admin rights, nothing
// installed system-wide. Only the user starts it (a button, a key or a yes in the terminal).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { configDir } from './config.js';

const RELEASES = 'https://api.github.com/repos/cloudflare/cloudflared/releases/latest';
const EXE = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';

export const localCloudflared = () => path.join(configDir(), 'bin', EXE);

/** The release file for this system, or null where Cloudflare publishes none. */
export function assetName(platform = process.platform, arch = process.arch) {
  const cpu = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm' }[arch];
  if (platform === 'win32') return { x64: 'cloudflared-windows-amd64.exe', arm64: 'cloudflared-windows-amd64.exe', ia32: 'cloudflared-windows-386.exe' }[arch] ?? null;
  if (platform === 'darwin') return cpu === 'amd64' || cpu === 'arm64' ? `cloudflared-darwin-${cpu}.tgz` : null;
  if (platform === 'linux') return cpu ? `cloudflared-linux-${cpu}` : null;
  return null;
}

export class InstallError extends Error {}

/** The first file in a (ustar) tar archive whose name ends in `name`. */
export function untar(buf, name) {
  for (let at = 0; at + 512 <= buf.length;) {
    const header = buf.subarray(at, at + 512);
    if (header.every((b) => b === 0)) break;
    const file = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    if ((type === '0' || type === '\0') && path.posix.basename(file) === name) return buf.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

/**
 * Downloads the latest cloudflared into the config folder and returns its path.
 * @param {{ onProgress?: (p: { received: number, total: number }) => void, releasesUrl?: string, asset?: string | null, fetchFn?: typeof fetch }} [o]
 */
export async function installCloudflared({ onProgress = () => {}, releasesUrl = process.env.LOCALHUB_CLOUDFLARED_RELEASES || RELEASES, asset = assetName(), fetchFn = fetch } = {}) {
  if (!asset) throw new InstallError(`Cloudflare publishes no cloudflared for ${process.platform} ${process.arch}`);
  const headers = { 'user-agent': 'localhub', accept: 'application/vnd.github+json' };
  const res = await fetchFn(releasesUrl, { headers, signal: AbortSignal.timeout(20000) }).catch((err) => { throw new InstallError(`Could not reach GitHub: ${err.message}`); });
  if (!res.ok) throw new InstallError(`GitHub answered ${res.status} for the cloudflared release`);
  const release = await res.json();
  const file = release.assets?.find((a) => a.name === asset);
  const sha = /^sha256:([0-9a-f]{64})$/.exec(file?.digest ?? '')?.[1];
  if (!file || !sha) throw new InstallError(`The cloudflared release ${release.tag_name ?? ''} has no checked ${asset}`);

  const dl = await fetchFn(file.browser_download_url, { headers: { 'user-agent': 'localhub' }, signal: AbortSignal.timeout(10 * 60_000) })
    .catch((err) => { throw new InstallError(`Download failed: ${err.message}`); });
  if (!dl.ok || !dl.body) throw new InstallError(`Download failed (${dl.status})`);
  const total = Number(dl.headers.get('content-length')) || file.size || 0;
  const chunks = [];
  let received = 0;
  let last = 0;
  for await (const chunk of dl.body) {
    chunks.push(chunk);
    received += chunk.length;
    if (Date.now() - last > 100) {
      last = Date.now();
      onProgress({ received, total });
    }
  }
  const data = Buffer.concat(chunks);
  onProgress({ received, total });
  if (crypto.createHash('sha256').update(data).digest('hex') !== sha) throw new InstallError('The downloaded cloudflared does not match its published SHA-256; it was not used');

  const binary = asset.endsWith('.tgz') ? untar(zlib.gunzipSync(data), 'cloudflared') : data;
  if (!binary) throw new InstallError('cloudflared was not in the downloaded archive');
  const target = localCloudflared();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.download`;
  fs.writeFileSync(temp, binary, { mode: 0o755 });
  fs.renameSync(temp, target); // replaces an older one in one step
  return { path: target, version: release.tag_name ?? null };
}

export function removeCloudflared() {
  fs.rmSync(localCloudflared(), { force: true });
}
