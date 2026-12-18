// HTTP client for a running LocalHub server, used by the terminal UI and the CLI.
// It reads the per-run token from the panel page, exactly as the browser does.

import { createServer } from '../server.js';

const TOKEN = /name="localhub-token" content="([0-9a-f]{64})"/;

// The version of the LocalHub answering on `port`, or null when none does.
export async function localHubVersion(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    const body = await res.json();
    return body.app === 'localhub' ? String(body.version) : null;
  } catch {
    return null;
  }
}

export const isLocalHub = async (port) => (await localHubVersion(port)) !== null;

// A LocalHub started before an update keeps running the old code, and a new one attaches to
// it. Returns the other version when it differs from this one, else null.
export async function otherVersion(port, version) {
  const other = await localHubVersion(port);
  return other && other !== version ? other : null;
}

export const oldHubMessage = (other, version, port) =>
  `LocalHub ${other} is already running on port ${port} and this is ${version}: close it (Ctrl+C in its terminal) and start again to use ${version}.`;

// Serves the panel from this process, or returns null when a LocalHub already runs on `port`.
/**
 * @param {number} port
 * @param {string} version
 * @param {{ autoStart?: boolean, updates?: boolean, onRestart?: ((resume: any[]) => void) | null }} [o] updates and onRestart: only the terminal UI
 */
export async function startOrAttach(port, version, { autoStart = false, updates = false, onRestart = null } = {}) {
  const server = createServer({ port, version, gateway: true, autoStart, updates, onRestart });
  const err = await new Promise((resolve) => {
    server.once('error', resolve);
    server.listen(port, '127.0.0.1', () => resolve(null));
  });
  if (!err) return server;
  if (err.code === 'EADDRINUSE' && (await isLocalHub(port))) return null;
  throw new Error(err.code === 'EADDRINUSE' ? `port ${port} is in use by another program. Try --port <n> or "lochub kill ${port}".` : err.message);
}

export async function connect(port) {
  const base = `http://127.0.0.1:${port}`;
  const page = await (await fetch(`${base}/`, { signal: AbortSignal.timeout(10000) })).text();
  const token = TOKEN.exec(page)?.[1];
  if (!token) throw new Error(`no LocalHub panel answered on port ${port}`);

  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { 'X-LocalHub-Token': token, ...(body && { 'Content-Type': 'application/json', Origin: base }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, body: data });
    return data;
  }

  // Server-sent events over fetch; reconnects until `signal` aborts. onOpen runs on every
  // (re)connect, so a caller can catch up on what it missed.
  async function events(onEvent, signal, onOpen) {
    while (!signal.aborted) {
      try {
        const res = await fetch(`${base}/api/events?token=${token}`, { signal });
        if (res.ok) onOpen?.();
        const decoder = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body) {
          buf += decoder.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event && data) onEvent(event, JSON.parse(data));
          }
        }
      } catch {
        // stream ended or server restarting: retry below
      }
      if (!signal.aborted) await new Promise((r) => setTimeout(r, 1000));
    }
  }

  return {
    base,
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body ?? {}),
    events,
  };
}
