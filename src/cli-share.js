// `lochub share`, `lochub shares`, `lochub unshare` and `lochub tunnel`: sharing from the terminal.
// They use the running LocalHub, or start one in this process for as long as the share lasts.
import readline from 'node:readline/promises';
import { styleText } from 'node:util';
import { connect, isLocalHub, startOrAttach } from './tui/client.js';
import { findProjectRoot, samePath } from './projects.js';
import * as share from './share.js';
import { assetName, installCloudflared } from './cloudflared.js';

// No cloudflared: ask once (or --yes), download it with a progress line, and carry on.
async function ensureCloudflared(yes) {
  if (share.findCloudflared()) return;
  const manual = `Install it with: ${share.installHint()}`;
  if (!assetName()) throw new Error(`sharing needs cloudflared. ${manual}`);
  if (!yes) {
    if (!process.stdin.isTTY) throw new Error(`sharing needs cloudflared: run again with --yes to download it, or ${manual}`);
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
    const answer = await rl.question(`Sharing needs cloudflared, Cloudflare's tunnel program. Download it into LocalHub's folder now? [Y/n] `);
    rl.close();
    if (/^n/i.test(answer.trim())) throw new Error(`sharing needs cloudflared. ${manual}`);
  }
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  const { version } = await installCloudflared({
    onProgress: ({ received, total }) => process.stderr.write(`\r  downloading cloudflared  ${mb(received)}${total ? ` / ${mb(total)}` : ''}   `),
  });
  process.stderr.write(`\r  ${styleText('green', '✓')} cloudflared ${version ?? ''} downloaded and checked            \n`);
}

const EXPIRY = { '15m': 15, '1h': 60, '8h': 480, '1d': 1440, never: null };
const out = (text) => process.stdout.write(`${text}\n`);
const dim = (text) => styleText('gray', text);

// "storefront", a project id, "." (the project in this folder) or a port number.
async function targetFor(client, what) {
  if (what && /^\d+$/.test(what)) return { port: Number(what) };
  let { projects } = await client.get('/api/projects');
  let project;
  if (!what || what === '.') {
    const dir = findProjectRoot(process.cwd());
    if (!dir) throw new Error('no package.json here: name a project or a port, such as lochub share storefront');
    project = projects.find((p) => samePath(p.path, dir)) ?? (await client.post('/api/projects', { path: dir })).projects[0];
  } else {
    const q = what.toLowerCase();
    project = projects.find((p) => p.id === what) ?? projects.find((p) => p.name.toLowerCase() === q || p.packageName?.toLowerCase() === q);
    if (!project) throw new Error(`no project "${what}"; projects: ${projects.map((p) => p.name).join(', ') || 'none'}`);
  }
  return { projectId: project.id };
}

/**
 * @param {{ what?: string, port: number, version: string, password?: string | true, expires?: string, viewOnly?: boolean, domain?: string, yes?: boolean }} o
 */
export async function shareCommand({ what, port, version, password, expires = '1h', viewOnly = false, domain, yes = false }) {
  if (!Object.hasOwn(EXPIRY, expires)) throw new Error(`--expires must be one of ${Object.keys(EXPIRY).join(', ')}`);
  await ensureCloudflared(yes);
  const server = await startOrAttach(port, version);
  const client = await connect(port);
  const target = await targetFor(client, what);
  const { share: s } = await client.post('/api/shares', {
    ...target, kind: domain ? 'domain' : 'quick', hostname: domain, password: password ?? null, expiresIn: EXPIRY[expires], viewOnly,
  }).catch(async (err) => {
    if (server) await server.shutdown();
    throw err;
  });
  out(`${styleText('yellow', '▽')} ${styleText('bold', `Sharing ${s.name}`)}`);
  out(`  ${styleText(['bold', 'cyan'], s.url)}`);
  if (s.password) out(`  ${dim('password')}  ${styleText('bold', s.password)}  ${dim('(any user name)')}`);
  out(`  ${dim([s.expiresAt ? `closes at ${new Date(s.expiresAt).toLocaleTimeString()}` : 'no time limit', s.viewOnly ? 'view only' : null].filter(Boolean).join(' · '))}`);
  out(dim(`  Anyone with the link can reach this dev server. Ctrl+C stops sharing.${server ? '' : ' It is also listed in the LocalHub panel.'}`));

  // Until Ctrl+C, or until the share ends by itself (expiry, tunnel gone).
  const end = await new Promise((resolve) => {
    process.once('SIGINT', () => resolve('stopped'));
    const timer = setInterval(async () => {
      const { shares } = await client.get('/api/shares').catch(() => ({ shares: null }));
      if (shares && !shares.some((x) => x.id === s.id)) {
        clearInterval(timer);
        resolve('ended');
      }
    }, 2000);
  });
  if (end === 'stopped') await client.post('/api/shares/stop', { id: s.id }).catch(() => {});
  out(dim(end === 'stopped' ? 'Stopped sharing.' : 'The share has ended.'));
  if (server) await server.shutdown();
  return 0;
}

export async function sharesCommand({ port, json }) {
  if (!(await isLocalHub(port))) {
    if (json) return out('[]');
    return out('No LocalHub is running, so nothing is shared.');
  }
  const { shares } = await (await connect(port)).get('/api/shares');
  if (json) return out(JSON.stringify(shares.map(({ password: _p, ...rest }) => rest), null, 2));
  if (!shares.length) return out('Nothing is shared.');
  for (const s of shares) {
    const left = s.expiresAt ? `${Math.max(0, Math.round((s.expiresAt - Date.now()) / 60000))} min left` : 'no time limit';
    out(`${s.id.padEnd(5)} ${s.name.padEnd(20)} ${s.url}  ${dim(`${left} · ${s.stats.requests} requests${s.password ? ' · password' : ''}${s.viewOnly ? ' · view only' : ''}`)}`);
  }
}

export async function unshareCommand({ port, id }) {
  if (!id) throw new Error('name a share (see lochub shares) or "all"');
  if (!(await isLocalHub(port))) throw new Error('no LocalHub is running, so nothing is shared');
  const client = await connect(port);
  const ids = id === 'all' ? (await client.get('/api/shares')).shares.map((s) => s.id) : [id];
  for (const x of ids) await client.post('/api/shares/stop', { id: x });
  out(ids.length ? `Stopped ${ids.length} share(s).` : 'Nothing was shared.');
}

// `lochub tunnel` (status), `lochub tunnel token` (reads it from stdin or a prompt), `lochub tunnel forget`.
export async function tunnelCommand({ port, sub }) {
  const running = await isLocalHub(port);
  const client = running ? await connect(port) : null;
  if (sub === 'token') {
    let token = '';
    if (process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      token = await rl.question('Paste the tunnel token from the Cloudflare dashboard, then press Enter: ');
      rl.close();
    } else for await (const chunk of process.stdin) token += chunk;
    if (client) await client.post('/api/tunnel', { token: token.trim() });
    else share.saveToken(token);
    return out('Saved the tunnel token. Own-domain shares can start now.');
  }
  if (sub === 'forget') {
    if (client) await client.post('/api/tunnel', { forget: true });
    else share.forgetToken();
    return out('Removed the tunnel token.');
  }
  if (sub) throw new Error(`unknown tunnel command "${sub}"; use token or forget`);
  out(`cloudflared  ${share.findCloudflared() ?? `not installed (${share.installHint()})`}`);
  out(`token        ${share.hasToken() ? 'saved' : 'not set (lochub tunnel token)'}`);
  out(dim(`Own-domain shares: point the tunnel's public hostnames to http://localhost:${share.DOMAIN_PORT}`));
}
