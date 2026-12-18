// Named addresses: requests for name.localhost are forwarded to that project's dev server.
// Browsers resolve every *.localhost name to this computer, so nothing has to be set up.
// Only names in the route table are forwarded (it is not an open proxy), and the dev server
// sees Host: localhost:<port>, which every dev server accepts.
import http from 'node:http';
import net from 'node:net';

const NAME = /^([a-z0-9-]{1,63})\.localhost(?::\d{1,5})?$/i;

// "storefront.localhost:7709" -> "storefront"; anything else -> null.
export function hostName(header) {
  const m = NAME.exec(String(header || ''));
  return m ? m[1].toLowerCase() : null;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function page(res, status, title, text) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:560px;margin:15vh auto;padding:0 24px;color:#222}@media(prefers-color-scheme:dark){body{background:#000;color:#ddd}}code{font:13px ui-monospace,monospace}</style>
<h1 style="font-size:20px">${escapeHtml(title)}</h1><p>${text}</p>`);
}

/**
 * @param {{ routes: (fresh?: boolean) => Promise<Map<string, { projectId: string, name: string, port: number | null, address: string | null }>>, panelUrl: () => string }} opts
 */
export function createGateway({ routes, panelUrl }) {
  // A route that is missing or not running may have just changed: look once more, freshly.
  async function find(name) {
    let route = (await routes()).get(name);
    if (!route?.port) route = (await routes(true)).get(name) ?? route;
    return route;
  }

  async function handleRequest(req, res) {
    const name = hostName(req.headers.host);
    const route = name && await find(name);
    const panel = `<a href="${escapeHtml(panelUrl())}">LocalHub</a>`;
    if (!route) return page(res, 404, `${name}.localhost`, `No project is named <code>${escapeHtml(name)}</code>. The names are listed in ${panel}.`);
    if (!route.port) {
      return page(res, 502, `${route.name} is not running`, `Start it with <code>lochub run</code> in its folder, or from ${panel}. This page works again as soon as its dev server listens.`);
    }
    forward(req, res, route);
  }

  // WebSocket (hot reload): forward the upgrade request as is and pipe both directions.
  async function handleUpgrade(req, socket, head) {
    socket.on('error', () => {});
    const name = hostName(req.headers.host);
    const route = name && await find(name).catch(() => null);
    if (!route?.port) return socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    forwardUpgrade(req, socket, head, route);
  }

  return { handleRequest, handleUpgrade };
}

// ---------- forwarding (also used by shares) ----------

/** @param {{ port: number, address: string, name?: string, proto?: string }} route */
function headersFor(req, route) {
  const headers = { ...req.headers, host: `localhost:${route.port}` };
  headers['x-forwarded-host'] = req.headers.host;
  headers['x-forwarded-proto'] = route.proto ?? (/** @type {any} */ (req.socket).encrypted ? 'https' : 'http');
  headers['x-forwarded-for'] = route.proto ? '' : req.socket.remoteAddress || '127.0.0.1';
  if (!headers['x-forwarded-for']) delete headers['x-forwarded-for'];
  return headers;
}

/** Forwards one HTTP request to a dev server and pipes the answer back. */
export function forward(req, res, route) {
  const upstream = http.request({ host: route.address, port: route.port, method: req.method, path: req.url, headers: headersFor(req, route) });
  upstream.on('response', (up) => {
    res.writeHead(up.statusCode ?? 502, up.statusMessage, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) page(res, 502, `${route.name ?? 'The dev server'} did not answer`, `Its dev server on port ${route.port} refused the connection. Is it still starting?`);
    else res.destroy();
  });
  // A browser that leaves mid-answer (a closed tab on a live stream) ends the upstream request too.
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
  return upstream;
}

/** WebSocket (hot reload): forwards the upgrade request as is and pipes both directions. */
export function forwardUpgrade(req, socket, head, route) {
  socket.on('error', () => {});
  const upstream = net.connect(route.port, route.address, () => {
    let text = `${req.method} ${req.url} HTTP/1.1\r\n`;
    for (const [k, v] of Object.entries(headersFor(req, route))) for (const one of [v].flat()) text += `${k}: ${one}\r\n`;
    upstream.write(`${text}\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  // HTTP server sockets stay half-open after the browser hangs up, so close both sides
  // ourselves: a socket left open here would leak on every page reload.
  upstream.on('error', () => socket.destroy());
  upstream.on('close', () => socket.end());
  socket.on('end', () => {
    upstream.destroy();
    socket.end();
  });
  socket.on('close', () => upstream.destroy());
  return upstream;
}

// Listens on `port` on both loopback addresses with the panel's handlers. Resolves with the
// servers that could listen; none when the port is taken or needs rights we do not have.
export async function listenLoopback(port, onRequest, onUpgrade, make = () => http.createServer()) {
  const servers = [];
  for (const host of ['127.0.0.1', '::1']) {
    const server = make();
    server.on('request', onRequest);
    server.on('upgrade', onUpgrade);
    const ok = await new Promise((resolve) => {
      server.once('error', () => resolve(false));
      server.listen(port, host, () => resolve(true));
    });
    if (ok) servers.push(server);
    else if (host === '127.0.0.1') return []; // without IPv4 the port is of no use
  }
  return servers;
}
