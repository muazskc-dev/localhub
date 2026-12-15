"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalHubApp = void 0;
const electron_1 = require("electron");
const path_1 = require("path");
const fs_1 = require("fs");
const url_1 = require("url");
const child_process_1 = require("child_process");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const http_proxy_middleware_1 = require("http-proxy-middleware");
const ws_1 = require("ws");
const http_1 = __importDefault(require("http"));
const electron_store_1 = __importDefault(require("electron-store"));
const chokidar_1 = __importDefault(require("chokidar"));
const portScanner_js_1 = require("./services/portScanner.js");
const projectScanner_js_1 = require("./services/projectScanner.js");
const processManager_js_1 = require("./services/processManager.js");
const settingsManager_js_1 = require("./services/settingsManager.js");
const projectStore_js_1 = require("./services/projectStore.js");
const __dirname = (0, path_1.resolve)((0, url_1.fileURLToPath)(import.meta.url), '..');
class LocalHubApp {
    mainWindow = null;
    expressApp;
    httpServer;
    wss;
    projectScanner;
    processManager;
    settingsManager;
    projectStore;
    portScanner;
    store;
    projectWatchers = new Map();
    constructor() {
        this.store = new electron_store_1.default({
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
        this.expressApp = (0, express_1.default)();
        this.httpServer = http_1.default.createServer(this.expressApp);
        this.wss = new ws_1.WebSocketServer({ server: this.httpServer, path: '/ws' });
        this.projectScanner = new projectScanner_js_1.ProjectScanner();
        this.processManager = new processManager_js_1.ProcessManager(this.wss);
        this.settingsManager = new settingsManager_js_1.SettingsManager(this.store);
        this.projectStore = new projectStore_js_1.ProjectStore(this.store);
        this.portScanner = new portScanner_js_1.portScanner();
        this.setupExpress();
        this.setupWebSocket();
        this.setupIpc();
    }
    setupExpress() {
        this.expressApp.use((0, cors_1.default)());
        this.expressApp.use(express_1.default.json());
        // Preview proxy - must be before other routes
        this.expressApp.use('/preview/:projectId/*', (req, res, next) => {
            const projectId = req.params.projectId;
            const project = this.projectStore.get(projectId);
            if (!project || !project.port) {
                return res.status(404).json({ error: 'Project not running' });
            }
            const targetPort = project.port;
            const proxy = (0, http_proxy_middleware_1.createProxyMiddleware)({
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
                if (!path)
                    return res.status(400).json({ success: false, error: 'Path required' });
                const project = await this.addProject(path);
                res.json({ success: true, project });
            }
            catch (error) {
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
            }
            catch (error) {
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
            }
            catch (error) {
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
                const result = await electron_1.dialog.showOpenDialog(this.mainWindow, {
                    properties: ['openDirectory'],
                    title: 'Select Project Folder'
                });
                if (!result.canceled && result.filePaths.length > 0) {
                    res.json({ success: true, path: result.filePaths[0] });
                }
                else {
                    res.json({ success: false, error: 'No folder selected' });
                }
            }
            catch (error) {
                res.status(500).json({ success: false, error: error.message });
            }
        });
        this.expressApp.post('/api/system/open-folder', (req, res) => {
            const { path } = req.body;
            if (path && (0, fs_1.existsSync)(path)) {
                electron_1.shell.openPath(path);
                res.json({ success: true });
            }
            else {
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
            this.portScanner.checkPort(port).then(inUse => {
                res.json({ port, inUse });
            });
        });
        this.expressApp.post('/api/ports/find', async (req, res) => {
            const { min, max } = req.body;
            const port = await this.portScanner.findAvailablePort(min || 3000, max || 9000);
            res.json({ port });
        });
        this.expressApp.post('/api/ports/kill', (req, res) => {
            const { port } = req.body;
            this.portScanner.killProcessOnPort(port).then(success => {
                res.json({ success });
            });
        });
    }
    setupWebSocket() {
        this.wss.on('connection', (ws) => {
            console.log('WebSocket client connected');
            ws.on('message', (data) => {
                try {
                    const message = JSON.parse(data.toString());
                    this.handleWebSocketMessage(ws, message);
                }
                catch (error) {
                    console.error('Invalid WS message:', error);
                }
            });
            ws.on('close', () => {
                console.log('WebSocket client disconnected');
            });
        });
    }
    handleWebSocketMessage(ws, message) {
        switch (message.type) {
            case 'subscribe':
                if (message.projectId) {
                    ws.projectId = message.projectId;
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
    broadcastToProject(projectId, message) {
        this.wss.clients.forEach(client => {
            if (client.readyState === ws_1.WebSocket.OPEN && client.projectId === projectId) {
                client.send(JSON.stringify(message));
            }
        });
    }
    async addProject(projectPath) {
        const normalizedPath = (0, path_1.resolve)(projectPath);
        const existing = this.projectStore.getAll().find(p => p.path === normalizedPath);
        if (existing) {
            this.projectStore.update(existing.id, { lastOpened: Date.now() });
            return existing;
        }
        const detection = await this.projectScanner.detect(normalizedPath);
        const port = await this.portScanner.findAvailablePort(3000, 9000);
        const project = {
            id: crypto.randomUUID(),
            name: detection.name || normalizedPath.split(/[\\/]/).pop() || 'Unknown',
            path: normalizedPath,
            framework: detection.framework,
            port,
            status: 'stopped',
            lastOpened: Date.now(),
            favorite: false
        };
        this.projectStore.add(project);
        this.watchProject(project);
        this.broadcastProjectsUpdate();
        return project;
    }
    removeProject(id) {
        this.stopProject(id);
        this.unwatchProject(id);
        this.projectStore.remove(id);
        this.broadcastProjectsUpdate();
    }
    watchProject(project) {
        if (this.projectWatchers.has(project.id))
            return;
        try {
            const watcher = chokidar_1.default.watch(project.path, {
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
        }
        catch (error) {
            console.error('Failed to watch project:', error);
        }
    }
    unwatchProject(id) {
        const watcher = this.projectWatchers.get(id);
        if (watcher) {
            watcher.close();
            this.projectWatchers.delete(id);
        }
    }
    async startProject(id) {
        const project = this.projectStore.get(id);
        if (!project)
            throw new Error('Project not found');
        this.projectStore.update(id, { status: 'starting' });
        this.broadcastProjectsUpdate();
        try {
            const result = await this.processManager.start(project);
            this.projectStore.update(id, {
                status: 'running',
                pid: result.pid,
                port: result.port
            });
            this.broadcastProjectsUpdate();
        }
        catch (error) {
            this.projectStore.update(id, { status: 'error' });
            this.broadcastProjectsUpdate();
            throw error;
        }
    }
    stopProject(id) {
        this.processManager.stop(id);
        this.projectStore.update(id, { status: 'stopped', pid: undefined });
        this.broadcastProjectsUpdate();
    }
    async restartProject(id) {
        this.stopProject(id);
        await new Promise(r => setTimeout(r, 500));
        await this.startProject(id);
    }
    openTerminal(projectId) {
        const project = this.projectStore.get(projectId);
        if (!project)
            return;
        const { terminalShell } = this.settingsManager.getSettings();
        const shell = terminalShell || (process.platform === 'win32' ? 'powershell.exe' : 'bash');
        const child = (0, child_process_1.spawn)(shell, {
            cwd: project.path,
            detached: true,
            stdio: 'ignore'
        });
        child.unref();
    }
    openInEditor(projectPath, editor) {
        const { editor: defaultEditor } = this.settingsManager.getSettings();
        const targetEditor = editor || defaultEditor;
        let command;
        let args;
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
                if (process.platform === 'win32') {
                    command = 'code';
                    args = [projectPath];
                }
                else {
                    command = 'code';
                    args = [projectPath];
                }
                break;
        }
        try {
            const child = (0, child_process_1.spawn)(command, args, { detached: true, stdio: 'ignore' });
            child.unref();
        }
        catch (error) {
            console.error('Failed to open editor:', error);
        }
    }
    broadcastProjectsUpdate() {
        const projects = this.projectStore.getAll();
        this.wss.clients.forEach(client => {
            if (client.readyState === ws_1.WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'projects_update', projects }));
            }
        });
    }
    setupIpc() {
        electron_1.ipcMain.handle('get-projects', () => this.projectStore.getAll());
        electron_1.ipcMain.handle('add-project', async (_, path) => this.addProject(path));
        electron_1.ipcMain.handle('remove-project', (_, id) => this.removeProject(id));
        electron_1.ipcMain.handle('start-project', async (_, id) => this.startProject(id));
        electron_1.ipcMain.handle('stop-project', (_, id) => this.stopProject(id));
        electron_1.ipcMain.handle('restart-project', async (_, id) => this.restartProject(id));
        electron_1.ipcMain.handle('get-project', (_, id) => this.projectStore.get(id));
        electron_1.ipcMain.handle('update-project', (_, id, updates) => {
            this.projectStore.update(id, updates);
            this.broadcastProjectsUpdate();
        });
        electron_1.ipcMain.handle('select-folder', async () => {
            const result = await electron_1.dialog.showOpenDialog(this.mainWindow, {
                properties: ['openDirectory'],
                title: 'Select Project Folder'
            });
            return result.canceled ? null : result.filePaths[0];
        });
        electron_1.ipcMain.handle('open-folder', (_, path) => electron_1.shell.openPath(path));
        electron_1.ipcMain.handle('open-editor', (_, path, editor) => this.openInEditor(path, editor));
        electron_1.ipcMain.handle('open-terminal', (_, projectId) => this.openTerminal(projectId));
        electron_1.ipcMain.handle('check-port', (_, port) => this.portScanner.checkPort(port));
        electron_1.ipcMain.handle('find-port', (_, min, max) => this.portScanner.findAvailablePort(min, max));
        electron_1.ipcMain.handle('kill-port', (_, port) => this.portScanner.killProcessOnPort(port));
        electron_1.ipcMain.handle('get-settings', () => this.settingsManager.getSettings());
        electron_1.ipcMain.handle('update-settings', (_, settings) => {
            this.settingsManager.updateSettings(settings);
            this.applySettings();
        });
        electron_1.ipcMain.handle('get-git-branch', async (_, projectPath) => {
            try {
                const { execa } = await Promise.resolve().then(() => __importStar(require('execa')));
                const result = await execa('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: projectPath });
                return result.stdout.trim();
            }
            catch {
                return null;
            }
        });
        electron_1.ipcMain.handle('get-package-scripts', async (_, projectPath) => {
            try {
                const pkgPath = (0, path_1.join)(projectPath, 'package.json');
                if (!(0, fs_1.existsSync)(pkgPath))
                    return {};
                const pkg = JSON.parse(await Promise.resolve().then(() => __importStar(require('fs'))).then(fs => fs.promises.readFile(pkgPath, 'utf-8')));
                return pkg.scripts || {};
            }
            catch {
                return {};
            }
        });
        electron_1.ipcMain.handle('run-script', async (_, projectId, script) => {
            const project = this.projectStore.get(projectId);
            if (!project)
                throw new Error('Project not found');
            await this.processManager.runScript(project, script);
        });
        electron_1.ipcMain.handle('read-env', async (_, projectPath) => {
            try {
                const envPath = (0, path_1.join)(projectPath, '.env');
                if (!(0, fs_1.existsSync)(envPath))
                    return {};
                const content = await Promise.resolve().then(() => __importStar(require('fs'))).then(fs => fs.promises.readFile(envPath, 'utf-8'));
                const env = {};
                content.split('\n').forEach(line => {
                    const match = line.match(/^([^#=]+)=(.*)$/);
                    if (match)
                        env[match[1].trim()] = match[2].trim();
                });
                return env;
            }
            catch {
                return {};
            }
        });
        electron_1.ipcMain.handle('write-env', async (_, projectPath, env) => {
            const envPath = (0, path_1.join)(projectPath, '.env');
            const content = Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
            await Promise.resolve().then(() => __importStar(require('fs'))).then(fs => fs.promises.writeFile(envPath, content));
        });
    }
    applySettings() {
        const settings = this.settingsManager.getSettings();
        if (settings.theme === 'dark')
            electron_1.nativeTheme.themeSource = 'dark';
        else if (settings.theme === 'light')
            electron_1.nativeTheme.themeSource = 'light';
        else
            electron_1.nativeTheme.themeSource = 'system';
    }
    async createWindow() {
        this.mainWindow = new electron_1.BrowserWindow({
            width: 1400,
            height: 900,
            minWidth: 1000,
            minHeight: 600,
            title: 'LocalHub',
            webPreferences: {
                preload: (0, path_1.join)(__dirname, 'preload/index.js'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true
            },
            icon: (0, path_1.join)(__dirname, '..', 'assets', 'icon.png'),
            titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
            show: false
        });
        this.mainWindow.once('ready-to-show', () => {
            this.mainWindow.show();
        });
        this.mainWindow.on('closed', () => {
            this.mainWindow = null;
        });
        if (process.env.NODE_ENV === 'development') {
            await this.mainWindow.loadURL('http://localhost:3000');
            this.mainWindow.webContents.openDevTools({ mode: 'detach' });
        }
        else {
            await this.mainWindow.loadFile((0, path_1.join)(__dirname, '..', 'renderer', 'out', 'index.html'));
        }
    }
    async start() {
        await electron_1.app.whenReady();
        const dataDir = electron_1.app.getPath('userData');
        const serverDir = (0, path_1.join)(dataDir, 'server');
        if (!(0, fs_1.existsSync)(serverDir))
            (0, fs_1.mkdirSync)(serverDir, { recursive: true });
        const PORT = 3001;
        this.httpServer.listen(PORT, () => {
            console.log(`Express + WS server running on port ${PORT}`);
        });
        await this.createWindow();
        const savedProjects = this.projectStore.getAll();
        for (const project of savedProjects) {
            this.watchProject(project);
        }
        this.broadcastProjectsUpdate();
        electron_1.app.on('activate', () => {
            if (electron_1.BrowserWindow.getAllWindows().length === 0)
                this.createWindow();
        });
    }
    async stop() {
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
exports.LocalHubApp = LocalHubApp;
const localHub = new LocalHubApp();
electron_1.app.whenReady().then(() => localHub.start());
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin')
        electron_1.app.quit();
});
electron_1.app.on('before-quit', async () => {
    await localHub.stop();
});
process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error);
});
process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
});
//# sourceMappingURL=index.js.map