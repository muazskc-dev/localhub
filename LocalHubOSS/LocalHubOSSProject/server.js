/**
 * LocalHub - Backend Server
 *
 * Cross-platform Node.js server for LocalHub
 * Serves the UI and provides the API
 *
 * @author LocalHub Contributors
 * @version 1.0.0
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const { existsSync, readFileSync, writeFileSync, mkdirSync } = require('fs');
const crypto = require('crypto');

// Logger
const logger = {
    info: (msg) => console.log(`[INFO] ${new Date().toISOString()} - ${msg}`),
    error: (msg, err) => console.error(`[ERROR] ${new Date().toISOString()} - ${msg}`, err || '')
};

// Configuration
const PORT = process.env.PORT || 3001;

// In-memory stores
const projects = new Map();
const usedPorts = new Set();
const processMap = new Map();
const logBuffers = new Map();
const projectWatchers = new Map();

// ============== Service Instances ==============
const { FrameworkDetector } = require('./server/services/frameworkDetector');
const { PortManager } = require('./server/services/portManager');
const { HistoryManager } = require('./server/services/historyManager');

const frameworkDetector = new FrameworkDetector();
const portManager = new PortManager({
    minPort: 3000,
    maxPort: 9999
});
const historyManager = new HistoryManager();

// Create Express app
const app = express();
const server = http.createServer(app);

// CORS - whitelist approach for security
const allowedOrigins = [
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
]; // Electron/VS Code debugging environments

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl, etc.)
        // or requests from allowed origins
        if (!origin || allowedOrigins.includes(origin) || origin.startsWith('vscode-webview://')) {
            callback(null, true);
        } else {
            logger.warn(`CORS blocked: ${origin}`);
            callback(new Error('Not allowed by CORS policy'));
        }
    },
    credentials: true
}));

app.use(express.json());

// Logger middleware
app.use((req, res, next) => {
    logger.info(`${req.method} ${req.path}`);
    next();
});

// Rate limiting for terminal exec endpoint
const rateLimiter = new Map();
const RATE_LIMIT = 20;
const WINDOW_MS = 60000;

function checkRateLimit(ip) {
    const now = Date.now();
    const record = rateLimiter.get(ip) || { count: 0, resetAt: now + WINDOW_MS };
    if (now > record.resetAt) {
        record.count = 0;
        record.resetAt = now + WINDOW_MS;
    }
    record.count++;
    rateLimiter.set(ip, record);
    return record.count <= RATE_LIMIT;
}

// Cleanup old entries periodically
setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of rateLimiter) {
        if (now > record.resetAt + 5000) rateLimiter.delete(ip);
    }
}, 30000);

// ============== Helper Functions ==============

// Use FrameworkDetector service for framework detection
function detectFramework(projectPath) {
    return frameworkDetector.detect(projectPath);
}

/**
 * Find and reserve an available port using PortManager (atomic operation)
 * @param {number} min - Minimum port number
 * @param {number} max - Maximum port number
 * @param {string} projectId - Project ID for reservation
 * @returns {Promise<number>} Reserved port number
 */
async function findAndReservePort(min = 3000, max = 9000, projectId = 'default') {
    const pm = new PortManager({ minPort: min, maxPort: max });
    return await pm.findAndReserve(min, projectId);
}

/**
 * Release a port using PortManager
 * @param {number} port - Port to release
 */
async function releasePortManaged(port) {
    await portManager.release(port);
}

// OPTIMIZED: Log broadcast batching
let _pendingLogBroadcast = false;
const MAX_BUFFER_SIZE = 500;

function addLog(projectId, type, data) {
    const buffer = logBuffers.get(projectId) || [];
    const entry = { type, data, timestamp: Date.now() };

    buffer.push(entry);

    // OPTIMIZED: Prevent memory leak - limit buffer size
    if (buffer.length > MAX_BUFFER_SIZE) {
        buffer.shift();
    }

    logBuffers.set(projectId, buffer);

    // OPTIMIZED: Batch WebSocket broadcasts
    if (!_pendingLogBroadcast) {
        _pendingLogBroadcast = true;
        setImmediate(() => {
            flushLogBroadcast();
            _pendingLogBroadcast = false;
        });
    }
}

function flushLogBroadcast() {
    for (const [projectId, buffer] of logBuffers) {
        if (buffer.length > 0) {
            const latestEntry = buffer[buffer.length - 1];
            const message = JSON.stringify({ type: 'log', projectId, ...latestEntry });
            wss.clients.forEach(client => {
                if (client.readyState === 1) {
                    try { client.send(message); } catch (e) { client.close(); }
                }
            });
        }
    }
}

function broadcastProjects() {
    const projectsList = Array.from(projects.values());

    // OPTIMIZED: Use only changed projects, not full list
    const message = JSON.stringify({
        type: 'projects_update',
        projects: projectsList,
        timestamp: Date.now()
    });

    wss.clients.forEach(client => {
        if (client.readyState === 1) {
            try { client.send(message); } catch (e) { client.close(); }
        }
    });
}

function startProjectProcess(project) {
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'cmd.exe' : '/bin/bash';
    const shellArgs = isWindows ? ['/c'] : ['-c'];

    let command = project.devCommand;
    if (command.includes('{port}')) {
        command = command.replace('{port}', project.port.toString());
    }

    const fullCommand = shellArgs.concat(command).join(' ');

    const child = spawn(shell, shellArgs.concat(fullCommand), {
        cwd: project.path,
        env: {
            ...process.env,
            PORT: project.port.toString(),
            NODE_ENV: 'development',
            FORCE_COLOR: '1'
        },
        shell: false,
        windowsHide: true
    });

    // Handle stdout
    child.stdout?.on('data', (data) => {
        addLog(project.id, 'stdout', data.toString());
    });

    // Handle stderr
    child.stderr?.on('data', (data) => {
        addLog(project.id, 'stderr', data.toString());
    });

    // Handle errors
    child.on('error', (error) => {
        addLog(project.id, 'stderr', `Error: ${error.message}`);
        project.status = 'error';
        project.pid = null;
        processMap.delete(project.id);
        releasePortManaged(project.port).catch(err => logger.error('Failed to release port', err));
        broadcastProjects();
    });

    // Handle exit
    child.on('exit', (code, signal) => {
        const exitCode = code ?? (signal ? 1 : 0);
        addLog(project.id, 'exit', `Process exited with code ${exitCode}`);
        project.status = 'stopped';
        project.pid = null;
        processMap.delete(project.id);
        releasePortManaged(project.port).catch(err => logger.error('Failed to release port', err));
        broadcastProjects();
    });

    return child;
}

// ============== API Routes ==============

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: Date.now(), version: '1.0.0' });
});

// System - Folder Selection (Electron native dialog)
app.post('/api/system/select-folder', async (req, res) => {
    // In standalone mode, this returns an error
    // In Electron, the preload script handles this
    res.json({ success: false, error: 'Use browser folder picker' });
});

// System - Open folder in explorer
app.post('/api/system/open-folder', (req, res) => {
    const { path } = req.body;
    if (!path) {
        return res.status(400).json({ success: false, error: 'Path required' });
    }

    const { exec } = require('child_process');
    try {
        if (process.platform === 'win32') {
            exec(`explorer "${path}"`);
        } else if (process.platform === 'darwin') {
            exec(`open "${path}"`);
        } else {
            exec(`xdg-open "${path}"`);
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get all projects
app.get('/api/projects', (req, res) => {
    res.json({ success: true, projects: Array.from(projects.values()) });
});

// Get single project
app.get('/api/projects/:id', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found' });
    }
    res.json({ success: true, project });
});

// Add project
app.post('/api/projects', async (req, res) => {
    try {
        const { path: projectPath, name, framework } = req.body;

        if (!projectPath) {
            return res.status(400).json({ success: false, error: 'Path required' });
        }

        // Check if already exists
        const existing = Array.from(projects.values()).find(p => p.path === projectPath);
        if (existing) {
            existing.lastOpened = Date.now();
            broadcastProjects();
            return res.json({ success: true, project: existing });
        }

        // Detect framework
        const detection = framework === 'auto' || !framework
            ? detectFramework(projectPath)
            : { ...detectFramework(projectPath), framework };

        const port = await portManager.findAndReserve(detection.defaultPort || 3000, 'new-project');

        const project = {
            id: crypto.randomUUID(),
            name: name || detection.name,
            path: projectPath,
            framework: detection.framework,
            packageManager: detection.packageManager,
            devCommand: detection.devCommand,
            previewCommand: detection.previewCommand,
            defaultPort: detection.defaultPort,
            port,
            status: 'stopped',
            pid: null,
            lastOpened: Date.now(),
            favorite: false,
            hasWebSupport: detection.hasWebSupport
        };

        projects.set(project.id, project);
        saveHistory();
        broadcastProjects();

        logger.info(`Project added: ${project.name} (${project.framework}) on port ${port}`);
        res.json({ success: true, project });
    } catch (error) {
        logger.error('Failed to add project', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Update project
app.post('/api/projects/:id/update', (req, res) => {
    const { id } = req.params;
    const project = projects.get(id);

    if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const { name, favorite, status } = req.body;
    if (name !== undefined) project.name = name;
    if (favorite !== undefined) project.favorite = favorite;
    if (status !== undefined) project.status = status;

    broadcastProjects();
    res.json({ success: true, project });
});

// Remove project
app.delete('/api/projects/:id', (req, res) => {
    const { id } = req.params;
    const project = projects.get(id);

    if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found' });
    }

    // Stop if running
    stopProject(id);

    projects.delete(id);
    saveHistory();
    broadcastProjects();

    logger.info(`Project removed: ${project.name}`);
    res.json({ success: true });
});

// Start project
app.post('/api/projects/:id/start', async (req, res) => {
    try {
        const { id } = req.params;
        const project = projects.get(id);

        if (!project) {
            return res.status(404).json({ success: false, error: 'Project not found' });
        }

        if (project.status === 'running') {
            return res.json({ success: true, project, message: 'Already running' });
        }

        // Get port
        const port = project.port || await portManager.findAndReserve(detection?.defaultPort || 3000, project.id);
        project.port = port;
        project.status = 'starting';
        broadcastProjects();

        // Start process
        const child = startProjectProcess(project);
        project.pid = child.pid;
        processMap.set(project.id, { child, port });

        // Wait for ready
        setTimeout(() => {
            if (project.status === 'starting') {
                project.status = 'running';
                broadcastProjects();
            }
        }, 3000);

        logger.info(`Project started: ${project.name} (PID: ${child.pid})`);
        res.json({ success: true, project });
    } catch (error) {
        logger.error('Failed to start project', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Stop project
app.post('/api/projects/:id/stop', (req, res) => {
    const { id } = req.params;
    const project = projects.get(id);

    if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found' });
    }

    stopProject(id);
    logger.info(`Project stopped: ${project.name}`);
    res.json({ success: true });
});

function stopProject(id) {
    const project = projects.get(id);
    const proc = processMap.get(id);

    if (proc) {
        try {
            if (process.platform === 'win32') {
                spawn('taskkill', ['/F', '/PID', proc.child.pid.toString()]);
            } else {
                proc.child.kill('SIGTERM');
            }
        } catch (e) {
            logger.error('Failed to kill process', e);
        }
        processMap.delete(id);
    }

    if (project) {
        project.status = 'stopped';
        project.pid = null;
        broadcastProjects();
    }
}

// Restart project
app.post('/api/projects/:id/restart', async (req, res) => {
    const { id } = req.params;

    stopProject(id);
    await new Promise(r => setTimeout(r, 500));

    // Start again
    const project = projects.get(id);
    if (project) {
        try {
            const port = project.port || await portManager.findAndReserve(project.defaultPort || 3000, project.id);
            project.port = port;
            project.status = 'starting';
            broadcastProjects();

            const child = startProjectProcess(project);
            project.pid = child.pid;
            processMap.set(project.id, { child, port });

            setTimeout(() => {
                if (project.status === 'starting') {
                    project.status = 'running';
                    broadcastProjects();
                }
            }, 3000);

            res.json({ success: true, project });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    } else {
        res.status(404).json({ success: false, error: 'Project not found' });
    }
});

// Get project scripts
app.get('/api/projects/:id/scripts', (req, res) => {
    const project = projects.get(req.params.id);
    if (!project) {
        return res.json({});
    }

    const pkgPath = path.join(project.path, 'package.json');
    if (existsSync(pkgPath)) {
        try {
            const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
            return res.json(pkg.scripts || {});
        } catch (e) {}
    }
    res.json({});
});

// Run specific script
app.post('/api/projects/:id/script', async (req, res) => {
    const { id } = req.params;
    const { script } = req.body;
    const project = projects.get(id);

    if (!project) {
        return res.status(404).json({ success: false, error: 'Project not found' });
    }

    try {
        const port = project.port || await portManager.findAndReserve(project.defaultPort || 3000, project.id);
        project.port = port;
        project.status = 'starting';
        broadcastProjects();

        const pm = project.packageManager || 'npm';
        const command = `${pm} run ${script}`;

        const child = startProjectProcess(project);
        project.pid = child.pid;
        processMap.set(project.id, { child, port });

        setTimeout(() => {
            if (project.status === 'starting') {
                project.status = 'running';
                broadcastProjects();
            }
        }, 3000);

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============== Port Management (PortManager) ==============
app.get('/api/ports/check/:port', async (req, res) => {
    const port = parseInt(req.params.port);
    const isAvailable = await portManager.isAvailable(port);
    const reserved = portManager.getForProject(port.toString());
    res.json({
        port,
        available: isAvailable,
        reserved: !!reserved,
        reservedBy: reserved || null
    });
});

app.get('/api/ports/find', async (req, res) => {
    try {
        const min = parseInt(req.query.min) || 3000;
        const max = parseInt(req.query.max) || 9000;
        const projectId = req.query.projectId || 'default';
        const port = await portManager.findAndReserve(min, projectId);
        res.json({ port, reservedFor: projectId });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/ports/reserved', (req, res) => {
    const reserved = portManager.getReserved();
    res.json({ ports: reserved });
});

app.post('/api/ports/release', async (req, res) => {
    const { port } = req.body;
    try {
        await portManager.release(port);
        res.json({ success: true, port });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

app.post('/api/ports/kill', async (req, res) => {
    const { port } = req.body;
    const reserved = portManager.getForProject(port.toString());

    try {
        if (process.platform === 'win32') {
            const { execSync } = require('child_process');
            const result = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { encoding: 'utf8' });
            const lines = result.trim().split('\n');
            for (const line of lines) {
                const parts = line.trim().split(/\s+/);
                const pid = parts[parts.length - 1];
                if (pid && pid !== '0') {
                    execSync(`taskkill /F /PID ${pid}`);
                }
            }
        } else {
            const { execSync } = require('child_process');
            execSync(`lsof -ti:${port} | xargs kill -9`);
        }

        // Release from PortManager if reserved
        if (reserved) {
            await portManager.release(port);
        }

        res.json({ success: true, port });
    } catch (error) {
        res.json({ success: false, error: error.message });
    }
});

// ============== i18n API ==============
const { getAll, getLanguages, isRTL, getDir } = require('./server/utils/i18n');

app.get('/api/i18n/languages', (req, res) => {
    res.json({ success: true, languages: getLanguages() });
});

app.get('/api/i18n/:lang', (req, res) => {
    const { lang } = req.params;
    const translations = getAll(lang);
    const languages = getLanguages();
    const currentLang = languages.find(l => l.code === lang) || languages[1];
    res.json({
        success: true,
        translations,
        currentLanguage: currentLang,
        languages,
        isRTL: isRTL(lang),
        dir: getDir(lang)
    });
});

// ============== History API (Persistence) ==============
// Load history on startup
const loadedHistory = historyManager.load();
if (loadedHistory.projects.length > 0) {
    loadedHistory.projects.forEach(p => {
        if (p.id && p.name && p.path) {
            projects.set(p.id, { ...p, pid: null, status: 'stopped' });
        }
    });
    logger.info(`Loaded ${projects.size} projects from history`);
}

app.get('/api/history/load', (req, res) => {
    const data = historyManager.load();
    res.json(data);
});

app.post('/api/history/save', (req, res) => {
    try {
        const projectList = Array.from(projects.values()).map(p => ({
            id: p.id,
            name: p.name,
            path: p.path,
            framework: p.framework,
            packageManager: p.packageManager,
            devCommand: p.devCommand,
            previewCommand: p.previewCommand,
            defaultPort: p.defaultPort,
            port: p.port,
            lastOpened: p.lastOpened,
            favorite: p.favorite,
            hasWebSupport: p.hasWebSupport
        }));

        historyManager.save({ projects: projectList, settings: {} });
        res.json({ success: true, count: projectList.length });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Auto-save on project changes
function saveHistory() {
    const projectList = Array.from(projects.values()).map(p => ({
        id: p.id,
        name: p.name,
        path: p.path,
        framework: p.framework,
        packageManager: p.packageManager,
        devCommand: p.devCommand,
        previewCommand: p.previewCommand,
        defaultPort: p.defaultPort,
        port: p.port,
        lastOpened: p.lastOpened,
        favorite: p.favorite,
        hasWebSupport: p.hasWebSupport
    }));
    historyManager.saveProjects(projectList);
}

// ============== WebSocket ==============

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
    logger.info('WebSocket client connected');

    ws.on('message', (data) => {
        try {
            const msg = JSON.parse(data.toString());

            if (msg.type === 'subscribe' && msg.projectId) {
                ws.projectId = msg.projectId;

                // Send buffered logs
                const buffer = logBuffers.get(msg.projectId);
                if (buffer) {
                    buffer.forEach(log => {
                        ws.send(JSON.stringify({ type: 'log', ...log }));
                    });
                }

                // Send current project status
                const project = projects.get(msg.projectId);
                if (project) {
                    ws.send(JSON.stringify({ type: 'project_status', project }));
                }
            }

            if (msg.type === 'terminal_input' && msg.projectId) {
                const proc = processMap.get(msg.projectId);
                if (proc?.child?.stdin?.writable) {
                    proc.child.stdin.write(msg.data);
                }
            }

            if (msg.type === 'terminal_resize' && msg.projectId) {
                // Handle terminal resize
            }

            if (msg.type === 'ping') {
                ws.send(JSON.stringify({ type: 'pong' }));
            }
        } catch (e) {
            logger.error('WebSocket message error', e);
        }
    });

    ws.on('close', () => {
        logger.info('WebSocket client disconnected');
    });
});

// ============== Serve UI ==============

const uiPath = path.join(__dirname, 'index.html');

app.get('/', (req, res) => {
    if (existsSync(uiPath)) {
        res.sendFile(uiPath);
    } else {
        res.status(404).send('UI not found. Please ensure index.html exists.');
    }
});

// ============== System Realtime Stats ==============

let lastCpuTimes = null;

app.get('/api/system/info', (req, res) => {
    res.json({
        dataDir: historyManager.getDataDir(),
        version: '1.0.0',
        platform: process.platform
    });
});

app.get('/api/system/realtime', (req, res) => {
    const os = require('os');
    const { execSync } = require('child_process');

    try {
        // CPU usage - calculate from os.cpus() times delta
        const cpus = os.cpus();
        let totalIdle = 0, totalDiff = 0;
        const currentTimes = cpus.map(c => c.times);

        if (lastCpuTimes) {
            for (let i = 0; i < cpus.length; i++) {
                const last = lastCpuTimes[i]?.times || { idle: 0, user: 0, sys: 0, irq: 0, nice: 0 };
                const curr = currentTimes[i]?.times || { idle: 0, user: 0, sys: 0, irq: 0, nice: 0 };

                const lastTotal = Object.values(last).reduce((a, b) => a + b, 0);
                const currTotal = Object.values(curr).reduce((a, b) => a + b, 0);
                const diff = currTotal - lastTotal;

                totalDiff += diff;
                totalIdle += curr.idle - last.idle;
            }
        }
        lastCpuTimes = cpus;

        const cpuUsage = (lastCpuTimes && totalDiff > 0)
            ? Math.max(0, Math.min(100, (1 - totalIdle / totalDiff) * 100))
            : 0;

        // Memory - instant from os module
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const memPercent = (usedMem / totalMem) * 100;

        // Disk - use PowerShell for Windows
        let diskUsed = 0, diskTotal = 0;
        try {
            if (process.platform === 'win32') {
                const drive = (process.env.SystemDrive || 'C:');
                const psCmd = `powershell -NoProfile -Command "Get-PSDrive -PSProvider FileSystem ${drive.replace(':', '')} | Select-Object Used,Free | ForEach-Object { $_.Used; $_.Free }"`;
                const output = execSync(psCmd, { encoding: 'utf8', timeout: 3000, windowsHide: true }).trim();
                const parts = output.split('\n').map(l => parseInt(l.trim()) || 0);
                diskUsed = parts[0] / (1024 * 1024 * 1024);
                diskTotal = (parts[0] + parts[1]) / (1024 * 1024 * 1024);
            }
        } catch {
            // Fallback: skip disk
        }

        const diskPercent = diskTotal > 0 ? (diskUsed / diskTotal) * 100 : 0;

        res.json({
            success: true,
            cpu: { usage: Math.round(cpuUsage * 10) / 10, cores: cpus.length },
            memory: {
                used: Math.round(usedMem / (1024 * 1024 * 1024) * 100) / 100,
                total: Math.round(totalMem / (1024 * 1024 * 1024) * 100) / 100,
                percent: Math.round(memPercent * 10) / 10
            },
            disk: {
                used: Math.round(diskUsed * 100) / 100,
                total: Math.round(diskTotal * 100) / 100,
                percent: Math.round(diskPercent * 10) / 10
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============== System Terminal ==============

// Open system terminal in a directory
app.post('/api/system/open-terminal', (req, res) => {
    const { path: dirPath } = req.body;
    const workDir = dirPath || __dirname;
    const isWin = process.platform === 'win32';

    try {
        if (isWin) {
            // Check if PowerShell is available
            const { execSync } = require('child_process');
            try {
                execSync('where powershell', { stdio: 'pipe' });
                // Open PowerShell in the directory
                spawn('powershell.exe', ['-NoExit', '-Command', `cd "${workDir}"`], {
                    cwd: workDir,
                    detached: true,
                    stdio: 'ignore',
                    windowsHide: false
                }).unref();
            } catch {
                // Fallback to cmd.exe
                spawn('cmd.exe', [], {
                    cwd: workDir,
                    detached: true,
                    stdio: 'ignore',
                    windowsHide: false
                }).unref();
            }
        } else if (process.platform === 'darwin') {
            // macOS - use Terminal.app
            spawn('open', ['-a', 'Terminal', workDir], {
                detached: true,
                stdio: 'ignore'
            }).unref();
        } else {
            // Linux - try common terminal emulators
            const terminals = ['gnome-terminal', 'konsole', 'xfce4-terminal', 'xterm'];
            const term = terminals.find(t => {
                try {
                    require('child_process').execSync(`which ${t}`, { stdio: 'pipe' });
                    return true;
                } catch { return false; }
            });
            if (term) {
                spawn(term, [], { cwd: workDir, detached: true, stdio: 'ignore' }).unref();
            }
        }
        res.json({ success: true });
    } catch (error) {
        logger.error('Failed to open terminal', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============== Global Error Handlers ==============

// 404 handler
app.use((req, res) => {
    res.status(404).json({ error: 'Not found', path: req.path });
});

// Unhandled error handler
app.use((err, req, res, next) => {
    logger.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error', message: err.message });
});

// ============== Start Server ==============

server.listen(PORT, () => {
    logger.info(`LocalHub server running on http://localhost:${PORT}`);
    logger.info(`UI: http://localhost:${PORT}/`);
    logger.info(`API: http://localhost:${PORT}/api`);
    logger.info(`WebSocket: ws://localhost:${PORT}/ws`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    logger.info('Shutting down...');

    // Stop all projects
    for (const [id] of processMap) {
        stopProject(id);
    }

    // Close server
    server.close(() => {
        logger.info('Server closed');
        process.exit(0);
    });

    // Force exit after 5 seconds
    setTimeout(() => {
        process.exit(1);
    }, 5000);
});

module.exports = { app, server };
