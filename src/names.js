// Names for projects under .localhost (storefront.localhost) and the table that maps each name
// to the port its dev server listens on right now.
import path from 'node:path';

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED = new Set(['localhub', 'www']);

// "@acme/Web App" -> "web-app": a valid DNS label, or "app".
export function slugify(name) {
  const last = String(name || '').split('/').pop();
  return last.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '') || 'app';
}

export const validHost = (host) => typeof host === 'string' && LABEL.test(host) && !RESERVED.has(host);

// Gives every project a unique `host`, keeping the ones already set. On a clash the parent
// folder's name is added (web, web-b), then a number. Returns whether anything changed.
export function assignHosts(projects) {
  const taken = new Set();
  let changed = false;
  for (const p of projects) {
    if (validHost(p.host) && !taken.has(p.host)) {
      taken.add(p.host);
      continue;
    }
    const base = slugify(p.name || path.basename(p.path));
    const parent = slugify(path.basename(path.dirname(p.path)));
    const candidates = [base, ...(parent !== base ? [`${base}-${parent}`.slice(0, 63)] : [])];
    let host = candidates.find((c) => validHost(c) && !taken.has(c));
    for (let n = 2; !host; n++) if (!taken.has(`${base}-${n}`)) host = `${base}-${n}`;
    p.host = host;
    taken.add(host);
    changed = true;
  }
  return changed;
}

// The address of a project: HTTPS once the certificate authority is trusted, and no port when
// the gateway has 80 (or 443) to itself, else the panel's port, which serves both.
export function urlFor(host, { http = null, https = null, tls = false, panelPort }) {
  if (tls) return https === 443 ? `https://${host}.localhost/` : `https://${host}.localhost:${panelPort}/`;
  return http === 80 ? `http://${host}.localhost/` : `http://${host}.localhost:${panelPort}/`;
}

// The address to reach a port on: IPv4 when the server accepts it, else ::1.
function loopbackFor(addresses) {
  return addresses.some((a) => a === '127.0.0.1' || a === '0.0.0.0' || a === '::') ? '127.0.0.1' : '::1';
}

// host -> { projectId, name, port, address }; port and address are null when the project's dev
// server is not running. The port is the one the project used last when it holds several.
export function routeTable(ports, projects) {
  const table = new Map();
  for (const p of projects) table.set(p.host, { projectId: p.id, name: p.name, port: null, address: null });
  const own = new Map();
  for (const entry of ports) {
    const id = entry.run?.projectId ?? entry.project?.id;
    if (!id || !['localhub', 'external', 'orphan'].includes(entry.source)) continue;
    own.set(id, [...(own.get(id) || []), entry]);
  }
  for (const p of projects) {
    const list = own.get(p.id);
    if (!list) continue;
    const main = list.find((e) => e.port === p.lastPort) ?? list.reduce((a, b) => (b.port < a.port ? b : a));
    table.set(p.host, { projectId: p.id, name: p.name, port: main.port, address: loopbackFor(main.addresses) });
  }
  return table;
}
