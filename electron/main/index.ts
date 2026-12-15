import { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } from 'electron';
import { join, resolve } from 'path';
import { existsSync, mkdirSync } from 'fs';
import { spawn } from 'child_process';
import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import Store from 'electron-store';
import chokidar from 'chokidar';
import { portScanner, findAvailablePort, checkPort } from './services/portScanner';
import { ProjectScanner } from './services/projectScanner';
import { ProcessManager } from './services/processManager';
import { SettingsManager } from './services/settingsManager';
import { ProjectStore } from './services/projectStore';

interface Project {
  id: string;
  name: string;
  path: string;
  framework: string;
  packageManager?: string;
  devCommand?: string;
  previewCommand?: string;
  defaultPort?: number;
  port: number | null;
  status: 'stopped' | 'starting' | 'running' | 'error';
  pid?: number;
  gitBranch?: string;
  lastOpened: number;
  favorite: boolean;
  hasWebSupport?: boolean;
}

interface LocalHubSettings {
  theme: 'light' | 'dark' | 'system';
  autoStartProjects: boolean;
  portRange: { min: number; max: number };
  terminalShell: string;
  editor: 'auto' | 'vscode' | 'cursor' | 'windsurf' | 'sublime';
  showSystemTray: boolean;
  minimizeToTray: boolean;
}

class LocalHubApp {
  private mainWindow: BrowserWindow | null = null;
  private expressApp: express.Express;
  private httpServer: http.Server;
  private wss: WebSocketServer;
  private projectScanner: ProjectScanner;
  private processManager: ProcessManager;
  private settingsManager: SettingsManager;
  private projectStore: ProjectStore;
  private store: Store<any>;
  private projectWatchers: Map<string, chokidar.FSWatcher> = new Map();

  constructor() {
    this.store = new Store({
      name: 'localhub-data',
      defaults: {
        projects: [],
        settings: {
          theme: 'system',
          autoStartProjects: false,
          portRange: { min: 3000, max: 9000 },
          terminalShell: process.platform === 'win32' ? 'powershell.exe' : 'bash',
          editor: 'auto',
          showSystemTray: true,
          minimizeToTray: false
        }
      }
    });

    this.expressApp = express();
    this.httpServer = http.createServer(this.expressApp);
    this.wss = new WebSocketServer({ server: this.httpServer, path: '/ws' });
    this.projectScanner = new ProjectScanner();
    this.processManager = new ProcessManager(this.wss);
    this.settingsManager = new SettingsManager(this.store);
    this.projectStore = new ProjectStore(this.store);

    // Setup process manager event handlers
    this.processManager.on('exit', (projectId: string, code: number) => {
      this.projectStore.update(projectId, { status: 'stopped', pid: undefined });
      this.broadcastProjectsUpdate();
    });

    this.processManager.on('ready', (projectId: string, port: number) => {
      this.projectStore.update(projectId, { status: 'running' });
      this.broadcastProjectsUpdate();
    });

    this.setupExpress();
    this.setupWebSocket();
    this.setupIpc();
  }

  private setupExpress() {
    this.expressApp.use(cors());
    this.expressApp.use(express.json());

    // Serve UI from LocalHubOSSProject
    const uiPath = join(__dirname, '..', '..', 'LocalHubOSSProject', 'index.html');
    this.expressApp.get('/', (req, res) => {
      if (existsSync(uiPath)) {
        res.sendFile(uiPath);
      } else {
        res.status(404).send('UI not found');
      }
    });

    // Preview proxy - must be before other routes
    this.expressApp.use('/preview/:projectId/*', (req, res, next) => {
      const projectId = req.params.projectId;
      const project = this.projectStore.get(projectId);
      if (!project || !project.port) {
        return res.status(404).json({ error: 'Project not running' });
      }
      const targetPort = project.port;
      const proxy = createProxyMiddleware({
        target: `http://localhost:${targetPort}`,
        changeOrigin: true,
        ws: true,
        logLevel: 'silent',
        pathRewrite: { [`^/preview/${projectId}`]: '' },
        onProxyRes: (proxyRes, req, res) => {
          delete proxyRes.headers['x-frame-options'];
          delete proxyRes.headers['content-security-policy'];
          res.setHeader('X-Frame-Options', 'ALLOWALL');
          res.setHeader('Access-Control-Allow-Origin', '*');
        }
      });
      proxy(req, res, next);
    });

    this.expressApp.get('/api/health', (req, res) => {
      res.json({ status: 'ok', timestamp: Date.now() });
    });

    this.expressApp.get('/api/projects', (req, res) => {
      const projects = this.projectStore.getAll();
      res.json({ success: true, projects });
    });

    this.expressApp.post('/api/projects', async (req, res) => {
      try {
        const { path } = req.body;
        if (!path) return res.status(400).json({ success: false, error: 'Path required' });

        const project = await this.addProject(path);
        res.json({ success: true, project });
      } catch (error: any) {
        res.status(500).json({ success: false, error: error.message });
      }
    });

    this.expressApp.delete('/api/projects/:id', (req, res) => {
      const { id } = req.params;
      this.removeProject(id);
      res.json({ success: true });
    });

    this.expressApp.post('/api/projects/:id/start', async (req, res) => {
      try {
        const { id } = req.params;
        await this.startProject(id);
        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ success: false, error: error.message });
      }
    });

    this.expressApp.post('/api/projects/:id/stop', (req, res) => {
      const { id } = req.params;
      this.stopProject(id);
      res.json({ success: true });
    });

    this.expressApp.post('/api/projects/:id/restart', async (req, res) => {
      try {
        const { id } = req.params;
        await this.restartProject(id);
        res.json({ success: true });
      } catch (error: any) {
        res.status(500).json({ success: false, error: error.message });
      }
    });

    this.expressApp.post('/api/projects/:id/terminal', (req, res) => {
      const { id } = req.params;
      this.openTerminal(id);
      res.json({ success: true });
    });

    this.expressApp.post('/api/system/select-folder', async (req, res) => {
      try {
        const result = await dialog.showOpenDialog(this.mainWindow!, {
          properties: ['openDirectory'],
          title: 'Select Project Folder'
        });
        if (!result.canceled && result.filePaths.length > 0) {
          res.json({ success: true, path: result.filePaths[0] });
        } else {
          res.json({ success: false, error: 'No folder selected' });
        }
      } catch (error: any) {
        res.status(500).json({ success: false, error: error.message });
      }
    });

    this.expressApp.post('/api/system/open-folder', (req, res) => {
      const { path } = req.body;
      if (path && existsSync(path)) {
        shell.openPath(path);
        res.json({ success: true });
      } else {
        res.status(400).json({ success: false, error: 'Invalid path' });
      }
    });

    this.expressApp.post('/api/system/open-editor', (req, res) => {
      const { path, editor } = req.body;
      this.openInEditor(path, editor);
      res.json({ success: true });
    });

    this.expressApp.get('/api/ports/check/:port', (req, res) => {
      const port = parseInt(req.params.port);
      checkPort(port).then((inUse: boolean) => {
        res.json({ port, inUse });
      });
    });

    this.expressApp.post('/api/ports/find', async (req, res) => {
      const { min, max } = req.body;
      const port = await findAvailablePort(min || 3000, max || 9000);
      res.json({ port });
    });

    this.expressApp.post('/api/ports/kill', (req, res) => {
      const { port } = req.body;
      portScanner.killProcessOnPort(port).then((success: boolean) => {
        res.json({ success });
      });
    });
  }

  private setupWebSocket() {
    this.wss.on('connection', (ws: WebSocket) => {
      console.log('WebSocket client connected');

      ws.on('message', (data: Buffer) => {
        try {
          const message = JSON.parse(data.toString());
          this.handleWebSocketMessage(ws, message);
        } catch (error) {
          console.error('Invalid WS message:', error);
        }
      });

      ws.on('close', () => {
        console.log('WebSocket client disconnected');
      });
    });
  }

  private handleWebSocketMessage(ws: WebSocket, message: any) {
    switch (message.type) {
      case 'subscribe':
        if (message.projectId) {
          (ws as any).projectId = message.projectId;
        }
        break;
      case 'terminal_input':
        this.processManager.sendInput(message.projectId, message.data);
        break;
      case 'terminal_resize':
        this.processManager.resizeTerminal(message.projectId, message.cols, message.rows);
        break;
      case 'ping':
        ws.send(JSON.stringify({ type: 'pong' }));
        break;
    }
  }

  private broadcastToProject(projectId: string, message: any) {
    this.wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN && (client as any).projectId === projectId) {
        client.send(JSON.stringify(message));
      }
    });
  }

  private async addProject(projectPath: string): Promise<Project> {
    const normalizedPath = resolve(projectPath);
    const existing = this.projectStore.getByPath(normalizedPath);
    if (existing) {
      this.projectStore.update(existing.id, { lastOpened: Date.now() });
      return existing;
    }

    const detection = await this.projectScanner.detect(normalizedPath);
    const port = await findAvailablePort(3000, 9000);

    const project: Project = {
      id: crypto.randomUUID(),
      name: detection.name || normalizedPath.split(/[\\/]/).pop() || 'Unknown',
      path: normalizedPath,
      framework: detection.framework,
      packageManager: detection.packageManager,
      devCommand: detection.devCommand,
      previewCommand: detection.previewCommand,
      defaultPort: detection.port,
      port,
      status: 'stopped',
      lastOpened: Date.now(),
      favorite: false,
      hasWebSupport: detection.hasWebSupport
    };

    this.projectStore.add(project);
    this.watchProject(project);
    this.broadcastProjectsUpdate();
    return project;
  }

  private removeProject(id: string) {
    this.stopProject(id);
    this.unwatchProject(id);
    this.projectStore.remove(id);
    this.broadcastProjectsUpdate();
  }

  private watchProject(project: Project) {
    if (this.projectWatchers.has(project.id)) return;

    try {
      const watcher = chokidar.watch(project.path, {
        ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/.next/**'],
        ignoreInitial: true,
        depth: 3
      });

      watcher.on('change', (filePath) => {
        if (filePath.endsWith('package.json')) {
          this.projectScanner.detect(project.path).then(detection => {
            this.projectStore.update(project.id, { framework: detection.framework });
            this.broadcastProjectsUpdate();
          });
        }
      });

      this.projectWatchers.set(project.id, watcher);
    } catch (error) {
      console.error('Failed to watch project:', error);
    }
  }

  private unwatchProject(id: string) {
    const watcher = this.projectWatchers.get(id);
    if (watcher) {
      watcher.close();
      this.projectWatchers.delete(id);
    }
  }

  private async startProject(id: string) {
    const project = this.projectStore.get(id);
    if (!project) throw new Error('Project not found');

    this.projectStore.update(id, { status: 'starting' });
    this.broadcastProjectsUpdate();

    try {
      const devCommand = project.devCommand || `${project.packageManager || 'npm'} run dev`;
      const result = await this.processManager.start({
        ...project,
        devCommand
      });
      this.projectStore.update(id, {
        status: 'running',
        pid: result.pid,
        port: result.port
      });
      this.broadcastProjectsUpdate();
    } catch (error: any) {
      this.projectStore.update(id, { status: 'error' });
      this.broadcastProjectsUpdate();
      throw error;
    }
  }

  private stopProject(id: string) {
    this.processManager.stop(id);
    this.projectStore.update(id, { status: 'stopped', pid: undefined });
    this.broadcastProjectsUpdate();
  }

  private async restartProject(id: string) {
    this.stopProject(id);
    await new Promise(r => setTimeout(r, 500));
    await this.startProject(id);
  }

  private openTerminal(projectId: string) {
    const project = this.projectStore.get(projectId);
    if (!project) return;

    const { terminalShell } = this.settingsManager.getSettings();
    const shell = terminalShell || (process.platform === 'win32' ? 'powershell.exe' : 'bash');

    const child = spawn(shell, {
      cwd: project.path,
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
  }

  private openInEditor(projectPath: string, editor?: string) {
    const { editor: defaultEditor } = this.settingsManager.getSettings();
    const targetEditor = editor || defaultEditor;

    let command: string;
    let args: string[];

    switch (targetEditor) {
      case 'vscode':
        command = 'code';
        args = [projectPath];
        break;
      case 'cursor':
        command = 'cursor';
        args = [projectPath];
        break;
      case 'windsurf':
        command = 'windsurf';
        args = [projectPath];
        break;
      case 'sublime':
        command = process.platform === 'win32' ? 'subl.exe' : 'subl';
        args = [projectPath];
        break;
      case 'auto':
      default:
        command = 'code';
        args = [projectPath];
        break;
    }

    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore' });
      child.unref();
    } catch (error) {
      console.error('Failed to open editor:', error);
    }
  }

  private broadcastProjectsUpdate() {
    const projects = this.projectStore.getAll();

    // Send to all WebSocket clients
    this.wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: 'projects_update', projects }));
      }
    });

    // Send to Electron renderer
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('projects-update', projects);
    }
  }

  private setupIpc() {
    ipcMain.handle('get-projects', () => this.projectStore.getAll());

    ipcMain.handle('add-project', async (_, path: string) => this.addProject(path));

    ipcMain.handle('remove-project', (_, id: string) => this.removeProject(id));

    ipcMain.handle('start-project', async (_, id: string) => this.startProject(id));

    ipcMain.handle('stop-project', (_, id: string) => this.stopProject(id));

    ipcMain.handle('restart-project', async (_, id: string) => this.restartProject(id));

    ipcMain.handle('get-project', (_, id: string) => this.projectStore.get(id));

    ipcMain.handle('update-project', (_, id: string, updates: Partial<Project>) => {
      this.projectStore.update(id, updates);
      this.broadcastProjectsUpdate();
    });

    ipcMain.handle('select-folder', async () => {
      const result = await dialog.showOpenDialog(this.mainWindow!, {
        properties: ['openDirectory'],
        title: 'Select Project Folder'
      });
      return result.canceled ? null : result.filePaths[0];
    });

    ipcMain.handle('open-folder', (_, path: string) => shell.openPath(path));

    ipcMain.handle('open-editor', (_, path: string, editor?: string) => this.openInEditor(path, editor));

    ipcMain.handle('open-terminal', (_, projectId: string) => this.openTerminal(projectId));

    ipcMain.handle('check-port', async (_, port: number) => checkPort(port));

    ipcMain.handle('find-port', async (_, min: number, max: number) => findAvailablePort(min, max));

    ipcMain.handle('kill-port', async (_, port: number) => portScanner.killProcessOnPort(port));

    ipcMain.handle('get-settings', () => this.settingsManager.getSettings());

    ipcMain.handle('update-settings', (_, settings: any) => {
      this.settingsManager.updateSettings(settings);
      this.applySettings();
    });

    ipcMain.handle('get-git-branch', async (_, projectPath: string) => {
      try {
        const { execa } = await import('execa');
        const result = await execa('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: projectPath });
        return result.stdout.trim();
      } catch {
        return null;
      }
    });

    ipcMain.handle('get-package-scripts', async (_, projectPath: string) => {
      try {
        const pkgPath = join(projectPath, 'package.json');
        if (!existsSync(pkgPath)) return {};
        const pkg = JSON.parse(await import('fs').then(fs => fs.promises.readFile(pkgPath, 'utf-8')));
        return pkg.scripts || {};
      } catch {
        return {};
      }
    });

    ipcMain.handle('run-script', async (_, projectId: string, script: string) => {
      const project = this.projectStore.get(projectId);
      if (!project) throw new Error('Project not found');
      await this.processManager.runScript(project, script);
    });

    ipcMain.handle('read-env', async (_, projectPath: string) => {
      try {
        const envPath = join(projectPath, '.env');
        if (!existsSync(envPath)) return {};
        const content = await import('fs').then(fs => fs.promises.readFile(envPath, 'utf-8'));
        const env: Record<string, string> = {};
        content.split('\n').forEach(line => {
          const match = line.match(/^([^#=]+)=(.*)$/);
          if (match) env[match[1].trim()] = match[2].trim();
        });
        return env;
      } catch {
        return {};
      }
    });

    ipcMain.handle('write-env', async (_, projectPath: string, env: Record<string, string>) => {
      const envPath = join(projectPath, '.env');
      const content = Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
      await import('fs').then(fs => fs.promises.writeFile(envPath, content));
    });
  }

  private applySettings() {
    const settings = this.settingsManager.getSettings();
    if (settings.theme === 'dark') nativeTheme.themeSource = 'dark';
    else if (settings.theme === 'light') nativeTheme.themeSource = 'light';
    else nativeTheme.themeSource = 'system';
  }

  public async createWindow() {
    // Get the correct paths
    const isDev = process.env.NODE_ENV === 'development';
    const preloadPath = isDev
      ? join(__dirname, '..', 'preload', 'index.js')
      : join(__dirname, 'preload', 'index.js');

    // Use LocalHubOSSProject's index.html as the UI
    const uiPath = join(__dirname, '..', '..', 'LocalHubOSSProject', 'index.html');

    this.mainWindow = new BrowserWindow({
      width: 1400,
      height: 900,
      minWidth: 1000,
      minHeight: 600,
      title: 'LocalHub',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false // Required for preload script
      },
      titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
      show: false
    });

    this.mainWindow.once('ready-to-show', () => {
      this.mainWindow!.show();
    });

    this.mainWindow.on('closed', () => {
      this.mainWindow = null;
    });

    if (isDev) {
      // Wait for dev server to be ready
      await this.waitForDevServer();
      await this.mainWindow.loadURL('http://localhost:3001');
      this.mainWindow.webContents.openDevTools({ mode: 'detach' });
    } else {
      await this.mainWindow.loadFile(uiPath);
    }
  }

  private async waitForDevServer(maxRetries = 30): Promise<void> {
    const max = maxRetries;
    for (let i = 0; i < max; i++) {
      try {
        const response = await fetch('http://localhost:3001/api/health');
        if (response.ok) return;
      } catch {}
      await new Promise(r => setTimeout(r, 1000));
    }
    throw new Error('Dev server did not start in time');
  }

  public async start() {
    await app.whenReady();

    const dataDir = app.getPath('userData');
    const serverDir = join(dataDir, 'server');
    if (!existsSync(serverDir)) mkdirSync(serverDir, { recursive: true });

    const PORT = 3001;
    this.httpServer.listen(PORT, () => {
      console.log(`LocalHub server running on port ${PORT}`);
      console.log(`UI: http://localhost:${PORT}/`);
    });

    await this.createWindow();

    const savedProjects = this.projectStore.getAll();
    for (const project of savedProjects) {
      this.watchProject(project);
    }

    this.broadcastProjectsUpdate();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) this.createWindow();
    });
  }

  public async stop() {
    (app as any).isQuitting = true;

    for (const project of this.projectStore.getAll()) {
      if (project.status === 'running') {
        this.stopProject(project.id);
      }
    }
    this.httpServer.close();
    this.wss.close();
    this.processManager.cleanup();
    for (const watcher of this.projectWatchers.values()) {
      watcher.close();
    }
  }
}

const localHub = new LocalHubApp();

app.whenReady().then(() => localHub.start());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  await localHub.stop();
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

export { LocalHubApp };
