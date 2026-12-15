import { createServer } from 'http';
import { parse } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createProxyMiddleware } from 'http-proxy-middleware';

export interface PreviewConfig {
  port: number;
  targetPort: number;
  projectPath: string;
  projectId: string;
}

export class PreviewEngine {
  private servers: Map<string, { server: any; wss: WebSocketServer; proxy: any }> = new Map();

  async startPreview(config: PreviewConfig): Promise<{ previewUrl: string }> {
    const { port, targetPort, projectPath, projectId } = config;

    const proxy = createProxyMiddleware({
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

    const server = createServer(async (req, res) => {
      const parsedUrl = parse(req.url || '/', true);
      const path = parsedUrl.pathname || '/';

      if (path.startsWith('/_localhub')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, projectId, port }));
        return;
      }

      if (path === '/hot-update.json' || path.includes('.hot-update.')) {
        res.setHeader('Cache-Control', 'no-store, must-revalidate');
      }

      proxy(req as any, res as any, () => {
        res.writeHead(404);
        res.end('Not found');
      });
    });

    const wss = new WebSocketServer({ server, path: '/_localhub/hmr' });

    wss.on('connection', (ws: WebSocket) => {
      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
        } catch {}
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.listen(port, () => resolve());
      server.on('error', reject);
    });

    this.servers.set(projectId, { server, wss, proxy });

    return { previewUrl: `http://localhost:${port}` };
  }

  stopPreview(projectId: string) {
    const entry = this.servers.get(projectId);
    if (entry) {
      entry.wss.close();
      entry.server.close();
      this.servers.delete(projectId);
    }
  }

  getPreviewUrl(projectId: string): string | null {
    const entry = this.servers.get(projectId);
    if (!entry) return null;
    const address = entry.server.address();
    return address ? `http://localhost:${address.port}` : null;
  }

  broadcastHMR(projectId: string, message: any) {
    const entry = this.servers.get(projectId);
    if (!entry) return;

    entry.wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify(message));
      }
    });
  }

  getAllPreviews(): Map<string, string> {
    const urls = new Map<string, string>();
    for (const [projectId, entry] of this.servers) {
      const address = entry.server.address();
      if (address) urls.set(projectId, `http://localhost:${address.port}`);
    }
    return urls;
  }

  cleanup() {
    for (const [projectId] of this.servers) {
      this.stopPreview(projectId);
    }
  }
}

export const previewEngine = new PreviewEngine();