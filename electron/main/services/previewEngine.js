"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.previewEngine = exports.PreviewEngine = void 0;
const http_1 = require("http");
const url_1 = require("url");
const ws_1 = require("ws");
const http_proxy_middleware_1 = require("http-proxy-middleware");
class PreviewEngine {
    servers = new Map();
    async startPreview(config) {
        const { port, targetPort, projectPath, projectId } = config;
        const proxy = (0, http_proxy_middleware_1.createProxyMiddleware)({
            target: `http://localhost:${targetPort}`,
            changeOrigin: true,
            ws: true,
            logLevel: 'silent',
            onError: (err) => {
                console.error(`[Preview:${projectId}] Proxy error:`, err.message);
            },
            onProxyReq: (proxyReq, req) => {
                const path = req.url || '/';
                if (path.endsWith('.html') || path === '/') {
                    proxyReq.setHeader('X-LocalHub-Preview', 'true');
                }
            },
            onProxyRes: (proxyRes, req, res) => {
                delete proxyRes.headers['x-frame-options'];
                delete proxyRes.headers['content-security-policy'];
                res.setHeader('X-Frame-Options', 'ALLOWALL');
                res.setHeader('Access-Control-Allow-Origin', '*');
            }
        });
        const server = (0, http_1.createServer)(async (req, res) => {
            const parsedUrl = (0, url_1.parse)(req.url || '/', true);
            const path = parsedUrl.pathname || '/';
            if (path.startsWith('/_localhub')) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true, projectId, port }));
                return;
            }
            if (path === '/hot-update.json' || path.includes('.hot-update.')) {
                res.setHeader('Cache-Control', 'no-store, must-revalidate');
            }
            proxy(req, res, () => {
                res.writeHead(404);
                res.end('Not found');
            });
        });
        const wss = new ws_1.WebSocketServer({ server, path: '/_localhub/hmr' });
        wss.on('connection', (ws) => {
            ws.on('message', (data) => {
                try {
                    const msg = JSON.parse(data.toString());
                    if (msg.type === 'ping')
                        ws.send(JSON.stringify({ type: 'pong' }));
                }
                catch { }
            });
        });
        await new Promise((resolve, reject) => {
            server.listen(port, () => resolve());
            server.on('error', reject);
        });
        this.servers.set(projectId, { server, wss, proxy });
        return { previewUrl: `http://localhost:${port}` };
    }
    stopPreview(projectId) {
        const entry = this.servers.get(projectId);
        if (entry) {
            entry.wss.close();
            entry.server.close();
            this.servers.delete(projectId);
        }
    }
    getPreviewUrl(projectId) {
        const entry = this.servers.get(projectId);
        if (!entry)
            return null;
        const address = entry.server.address();
        return address ? `http://localhost:${address.port}` : null;
    }
    broadcastHMR(projectId, message) {
        const entry = this.servers.get(projectId);
        if (!entry)
            return;
        entry.wss.clients.forEach(client => {
            if (client.readyState === ws_1.WebSocket.OPEN) {
                client.send(JSON.stringify(message));
            }
        });
    }
    getAllPreviews() {
        const urls = new Map();
        for (const [projectId, entry] of this.servers) {
            const address = entry.server.address();
            if (address)
                urls.set(projectId, `http://localhost:${address.port}`);
        }
        return urls;
    }
    cleanup() {
        for (const [projectId] of this.servers) {
            this.stopPreview(projectId);
        }
    }
}
exports.PreviewEngine = PreviewEngine;
exports.previewEngine = new PreviewEngine();
//# sourceMappingURL=previewEngine.js.map