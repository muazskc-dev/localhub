/**
 * API Routes
 *
 * All REST API endpoints for LocalHub
 */

const express = require('express');
const router = express.Router();
const { t, getAll, getLanguages, isRTL, getDir } = require('../utils/i18n');

module.exports = function apiRoutes(services) {
    const { projectStore, processManager, frameworkDetector, portManager, logManager } = services;

    // ========================================
    // TRANSLATIONS
    // ========================================

    /**
     * Get all translations for a language
     * GET /api/i18n/:lang
     */
    router.get('/i18n/:lang', (req, res) => {
        const { lang } = req.params;
        const translations = getAll(lang);
        const languages = getLanguages();
        const currentLang = languages.find(l => l.code === lang) || languages[1]; // Default to English

        res.json({
            success: true,
            translations,
            currentLanguage: currentLang,
            languages,
            isRTL: isRTL(lang),
            dir: getDir(lang)
        });
    });

    /**
     * Get supported languages
     * GET /api/i18n/languages
     */
    router.get('/i18n/languages', (req, res) => {
        res.json({
            success: true,
            languages: getLanguages()
        });
    });

    // ========================================
    // PROJECTS
    // ========================================

    /**
     * Get all projects
     * GET /api/projects
     */
    router.get('/projects', async (req, res) => {
        try {
            await projectStore.init();
            const options = {
                status: req.query.status,
                framework: req.query.framework,
                favorite: req.query.favorite === 'true' ? true : req.query.favorite === 'false' ? false : undefined,
                search: req.query.search,
                sortBy: req.query.sortBy || 'updatedAt',
                sortOrder: req.query.sortOrder || 'desc'
            };

            const projects = projectStore.getAll(options);
            res.json({ success: true, projects });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Get single project
     * GET /api/projects/:id
     */
    router.get('/projects/:id', async (req, res) => {
        try {
            await projectStore.init();
            const project = projectStore.get(req.params.id);

            if (!project) {
                return res.status(404).json({ success: false, error: 'Project not found' });
            }

            // Get process status if running
            const processStatus = processManager.getStatus(req.params.id);

            res.json({
                success: true,
                project: {
                    ...project,
                    process: processStatus
                }
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Add new project
     * POST /api/projects
     */
    router.post('/projects', async (req, res) => {
        try {
            await projectStore.init();

            const { name, path, framework, customCommand, preferredPort } = req.body;

            if (!name) {
                return res.status(400).json({ success: false, error: 'Project name is required' });
            }

            if (!path) {
                return res.status(400).json({ success: false, error: 'Project path is required' });
            }

            // Check if path already registered
            const existing = projectStore.findByPath(path);
            if (existing) {
                return res.status(400).json({
                    success: false,
                    error: 'This folder is already registered',
                    existingProject: existing
                });
            }

            // Auto-detect framework if not specified
            let detectedFramework = framework;
            if (!framework || framework === 'auto') {
                const detection = await frameworkDetector.detect(path);
                detectedFramework = detection.framework;
            }

            const project = await projectStore.add({
                name,
                path,
                framework: detectedFramework,
                customCommand,
                preferredPort: preferredPort || frameworkDetector.rules.find(r => r.name === detectedFramework)?.defaultPort || 3000
            });

            res.status(201).json({ success: true, project });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Update project
     * PATCH /api/projects/:id
     */
    router.patch('/projects/:id', async (req, res) => {
        try {
            const project = await projectStore.update(req.params.id, req.body);

            if (!project) {
                return res.status(404).json({ success: false, error: 'Project not found' });
            }

            res.json({ success: true, project });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Delete project
     * DELETE /api/projects/:id
     */
    router.delete('/projects/:id', async (req, res) => {
        try {
            // Stop if running
            await processManager.stop(req.params.id);

            const deleted = await projectStore.delete(req.params.id);

            if (!deleted) {
                return res.status(404).json({ success: false, error: 'Project not found' });
            }

            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Toggle favorite
     * POST /api/projects/:id/favorite
     */
    router.post('/projects/:id/favorite', async (req, res) => {
        try {
            const project = await projectStore.toggleFavorite(req.params.id);

            if (!project) {
                return res.status(404).json({ success: false, error: 'Project not found' });
            }

            res.json({ success: true, project });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Detect framework
     * GET /api/projects/detect?path=...
     */
    router.get('/projects/detect', async (req, res) => {
        try {
            const { path } = req.query;

            if (!path) {
                return res.status(400).json({ success: false, error: 'Path is required' });
            }

            const detection = await frameworkDetector.detect(path);
            res.json({ success: true, detection });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // PROCESS MANAGEMENT
    // ========================================

    /**
     * Start project
     * POST /api/process/start/:id
     */
    router.post('/process/start/:id', async (req, res) => {
        try {
            const result = await processManager.start(req.params.id);

            // Update project status
            await projectStore.updateStatus(req.params.id, 'running', {
                port: result.port,
                pid: result.pid
            });

            res.json({ success: true, ...result });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Stop project
     * POST /api/process/stop/:id
     */
    router.post('/process/stop/:id', async (req, res) => {
        try {
            const result = await processManager.stop(req.params.id);

            // Update project status
            await projectStore.updateStatus(req.params.id, 'stopped');

            res.json({ success: true, ...result });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Restart project
     * POST /api/process/restart/:id
     */
    router.post('/process/restart/:id', async (req, res) => {
        try {
            const result = await processManager.restart(req.params.id);

            await projectStore.updateStatus(req.params.id, 'running', {
                port: result.port,
                pid: result.pid
            });

            res.json({ success: true, ...result });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Get process status
     * GET /api/process/status/:id
     */
    router.get('/process/status/:id', (req, res) => {
        try {
            const status = processManager.getStatus(req.params.id);
            res.json({ success: true, status });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Get all running processes
     * GET /api/process/list
     */
    router.get('/process/list', (req, res) => {
        try {
            const processes = processManager.getAll();
            res.json({ success: true, processes });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // LOGS
    // ========================================

    /**
     * Get logs for project
     * GET /api/logs/:id
     */
    router.get('/logs/:id', (req, res) => {
        try {
            const options = {
                type: req.query.type,
                search: req.query.search,
                since: req.query.since ? parseInt(req.query.since) : undefined,
                limit: req.query.limit ? parseInt(req.query.limit) : undefined,
                reverse: req.query.reverse === 'true'
            };

            const logs = logManager.get(req.params.id, options);
            const count = logManager.count(req.params.id);

            res.json({ success: true, logs, count });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Subscribe to logs (SSE)
     * GET /api/logs/:id/stream
     */
    router.get('/logs/:id/stream', (req, res) => {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');

        const unsubscribe = logManager.subscribe(req.params.id, res);

        req.on('close', () => {
            unsubscribe();
        });
    });

    /**
     * Clear logs
     * DELETE /api/logs/:id
     */
    router.delete('/logs/:id', (req, res) => {
        try {
            logManager.clear(req.params.id);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // PORTS
    // ========================================

    /**
     * Get port stats
     * GET /api/ports
     */
    router.get('/ports', async (req, res) => {
        try {
            const stats = portManager.getStats();
            const reserved = portManager.getReserved();
            const inUse = await portManager.scanPorts();

            res.json({
                success: true,
                stats,
                reserved,
                inUse
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Check port availability
     * GET /api/ports/check/:port
     */
    router.get('/ports/check/:port', async (req, res) => {
        try {
            const port = parseInt(req.params.port);
            const available = await portManager.isAvailable(port);

            res.json({
                success: true,
                port,
                available
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Find available port
     * GET /api/ports/find
     */
    router.get('/ports/find', async (req, res) => {
        try {
            const preferred = req.query.preferred ? parseInt(req.query.preferred) : 3000;
            const port = await portManager.findAvailable(preferred);

            res.json({
                success: true,
                port,
                preferred
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // SETTINGS
    // ========================================

    /**
     * Get settings
     * GET /api/settings
     */
    router.get('/settings', async (req, res) => {
        try {
            await projectStore.init();

            // Load settings from projects store
            const settingsPath = require('path').join(process.cwd(), 'data', 'settings.json');
            const fs = require('fs');

            let settings = {
                language: 'en',
                theme: 'dark',
                focusMode: true,
                autoStop: true,
                defaultBrowser: 'system'
            };

            try {
                const data = fs.readFileSync(settingsPath, 'utf-8');
                settings = { ...settings, ...JSON.parse(data) };
            } catch {
                // Use defaults
            }

            res.json({ success: true, settings });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Update settings
     * PATCH /api/settings
     */
    router.patch('/settings', async (req, res) => {
        try {
            const fs = require('fs');
            const path = require('path');

            const settingsPath = path.join(process.cwd(), 'data', 'settings.json');
            const dir = path.dirname(settingsPath);

            fs.mkdirSync(dir, { recursive: true });

            let settings = {};
            try {
                const data = fs.readFileSync(settingsPath, 'utf-8');
                settings = JSON.parse(data);
            } catch {
                // Use defaults
            }

            settings = { ...settings, ...req.body };
            fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

            res.json({ success: true, settings });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // SYSTEM
    // ========================================

    /**
     * Get system info
     * GET /api/system
     */
    router.get('/system', (req, res) => {
        try {
            const os = require('os');

            res.json({
                success: true,
                system: {
                    platform: os.platform(),
                    arch: os.arch(),
                    cpus: os.cpus().length,
                    cpuModel: os.cpus()[0]?.model || 'Unknown',
                    totalMemory: os.totalmem(),
                    freeMemory: os.freemem(),
                    usedMemory: os.totalmem() - os.freemem(),
                    homedir: os.homedir(),
                    hostname: os.hostname(),
                    uptime: os.uptime(),
                    nodeVersion: process.version,
                    pid: process.pid
                }
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Get real-time system stats (lightweight)
     * GET /api/system/realtime
     */
    let lastCpuTimes = null;
    router.get('/system/realtime', (req, res) => {
        try {
            const os = require('os');
            const { execSync } = require('child_process');

            // CPU usage - calculate from os.cpus() times (lightweight)
            const cpus = os.cpus();
            let totalIdle = 0, totalTick = 0;
            const currentTimes = cpus.map(c => c.times);

            if (lastCpuTimes) {
                for (let i = 0; i < cpus.length; i++) {
                    const last = lastCpuTimes[i]?.times || { idle: 0, user: 0, sys: 0, irq: 0 };
                    const curr = currentTimes[i] || { idle: 0, user: 0, sys: 0, irq: 0 };

                    const lastTotal = last.idle + last.user + last.sys + last.irq;
                    const currTotal = curr.idle + curr.user + curr.sys + curr.irq;
                    const totalDiff = currTotal - lastTotal;

                    if (totalDiff > 0) {
                        totalIdle += (curr.idle - last.idle) / totalDiff;
                        totalTick += totalDiff;
                    }
                }
                lastCpuTimes = cpus;
            } else {
                lastCpuTimes = cpus;
            }

            const cpuUsage = lastCpuTimes && totalTick > 0
                ? (1 - totalIdle / cpus.length) * 100
                : 0;

            // Memory - instant from os module
            const totalMem = os.totalmem();
            const freeMem = os.freemem();
            const usedMem = totalMem - freeMem;
            const memPercent = (usedMem / totalMem) * 100;

            // Disk - lightweight check using PowerShell for Windows
            let diskUsed = 0, diskTotal = 0;
            try {
                const sysDrive = process.env.SystemDrive || 'C:';
                if (process.platform === 'win32') {
                    const psCmd = `powershell -NoProfile -Command "(Get-PSDrive -Name '${sysDrive.replace(':', '')}' | Select-Object -ExpandProperty Used), (Get-PSDrive -Name '${sysDrive.replace(':', '')}' | Select-Object -ExpandProperty Capacity)"`;
                    const output = execSync(psCmd, { encoding: 'utf8', timeout: 3000, windowsHide: true });
                    const lines = output.trim().split('\n').map(l => parseInt(l.trim()) || 0);
                    diskUsed = (lines[0] || 0) / (1024 * 1024 * 1024); // bytes to GB
                    diskTotal = (lines[1] || 0) / (1024 * 1024 * 1024);
                } else {
                    // Linux/macOS fallback
                    const diskCmd = process.platform === 'darwin'
                        ? "df -g / | tail -1 | awk '{print $2\",\"$3}'"
                        : "df -BG / | tail -1 | awk '{print $2\",\"$3}'";
                    const output = execSync(diskCmd, { encoding: 'utf8', timeout: 3000 });
                    const parts = output.trim().replace(/[A-Z]/g, '').split(',');
                    diskTotal = parseFloat(parts[0]) || 0;
                    diskUsed = parseFloat(parts[1]) || 0;
                }
            } catch {
                // Fallback: show 0/0
            }

            const diskPercent = diskTotal > 0 ? (diskUsed / diskTotal) * 100 : 0;

            res.json({
                success: true,
                cpu: {
                    usage: Math.max(0, Math.min(100, cpuUsage)),
                    cores: cpus.length
                },
                memory: {
                    used: usedMem / (1024 * 1024 * 1024), // GB
                    total: totalMem / (1024 * 1024 * 1024),
                    percent: memPercent
                },
                disk: {
                    used: diskUsed,
                    total: diskTotal,
                    percent: diskPercent
                }
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * Get stats
     * GET /api/stats
     */
    router.get('/stats', async (req, res) => {
        try {
            await projectStore.init();

            res.json({
                success: true,
                stats: {
                    projects: projectStore.getStats(),
                    logs: logManager.getStats(),
                    ports: portManager.getStats(),
                    processes: processManager.getAll().length
                }
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // ========================================
    // DEVELOPER TOOLS
    // ========================================

    /**
     * Get git branch for a project
     * POST /api/dev/git-branch
     */
    router.post('/dev/git-branch', (req, res) => {
        const { exec } = require('child_process');
        const { cwd } = req.body;
        if (!cwd) return res.json({ success: false, error: 'No path' });

        exec('git rev-parse --abbrev-ref HEAD', { cwd, timeout: 5000 }, (err, stdout) => {
            if (err) return res.json({ success: true, branch: null, git: false });
            res.json({ success: true, branch: stdout.trim(), git: true });
        });
    });

    /**
     * Get package.json scripts
     * POST /api/dev/scripts
     */
    router.post('/dev/scripts', (req, res) => {
        const fs = require('fs');
        const path = require('path');
        const { cwd } = req.body;
        if (!cwd) return res.json({ success: false, scripts: {} });

        try {
            const pkgPath = path.join(cwd, 'package.json');
            if (fs.existsSync(pkgPath)) {
                const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
                res.json({ success: true, scripts: pkg.scripts || {}, name: pkg.name || '' });
            } else {
                res.json({ success: true, scripts: {}, name: '' });
            }
        } catch (e) {
            res.json({ success: true, scripts: {}, name: '' });
        }
    });

    /**
     * Check if port is in use
     * POST /api/dev/check-port
     */
    router.post('/dev/check-port', (req, res) => {
        const { exec } = require('child_process');
        const os = require('os');
        const { port } = req.body;
        if (!port) return res.json({ success: false, inUse: false });

        const platform = os.platform();
        let cmd;
        if (platform === 'win32') {
            cmd = `netstat -ano | findstr :${port} | findstr LISTENING`;
        } else {
            cmd = `lsof -i :${port} -t`;
        }

        exec(cmd, { timeout: 5000 }, (err, stdout) => {
            const inUse = !!(stdout && stdout.trim());
            res.json({ success: true, inUse, port: parseInt(port) });
        });
    });

    /**
     * Read .env file
     * POST /api/dev/env-read
     */
    router.post('/dev/env-read', (req, res) => {
        const fs = require('fs');
        const path = require('path');
        const { cwd } = req.body;
        if (!cwd) return res.json({ success: false, env: {} });

        try {
            const envPath = path.join(cwd, '.env');
            if (fs.existsSync(envPath)) {
                const content = fs.readFileSync(envPath, 'utf8');
                const env = {};
                content.split('\n').forEach(line => {
                    const match = line.match(/^([^#=]+)=(.*)$/);
                    if (match) env[match[1].trim()] = match[2].trim();
                });
                res.json({ success: true, env, exists: true });
            } else {
                res.json({ success: true, env: {}, exists: false });
            }
        } catch (e) {
            res.json({ success: true, env: {}, exists: false });
        }
    });

    /**
     * Save .env file
     * POST /api/dev/env-save
     */
    router.post('/dev/env-save', (req, res) => {
        const fs = require('fs');
        const path = require('path');
        const { cwd, env } = req.body;
        if (!cwd || !env) return res.json({ success: false });

        try {
            const envPath = path.join(cwd, '.env');
            const content = Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n');
            fs.writeFileSync(envPath, content + '\n');
            res.json({ success: true });
        } catch (e) {
            res.json({ success: false, error: e.message });
        }
    });

    /**
     * Get project file count & size
     * POST /api/dev/project-info
     */
    router.post('/dev/project-info', (req, res) => {
        const fs = require('fs');
        const path = require('path');
        const { cwd } = req.body;
        if (!cwd) return res.json({ success: false });

        try {
            let fileCount = 0;
            let totalSize = 0;
            const maxDepth = 3;

            function scan(dir, depth) {
                if (depth > maxDepth) return;
                try {
                    const items = fs.readdirSync(dir, { withFileTypes: true });
                    for (const item of items) {
                        if (item.name === 'node_modules' || item.name === '.git' || item.name === '.next' || item.name === 'dist') continue;
                        const fullPath = path.join(dir, item.name);
                        if (item.isDirectory()) {
                            scan(fullPath, depth + 1);
                        } else {
                            fileCount++;
                            try { totalSize += fs.statSync(fullPath).size; } catch(e) {}
                        }
                    }
                } catch(e) {}
            }

            scan(cwd, 0);
            res.json({
                success: true,
                fileCount,
                totalSize: (totalSize / 1024).toFixed(1) + ' KB'
            });
        } catch (e) {
            res.json({ success: false });
        }
    });

    /**
     * Get active LocalHub ports
     * GET /api/dev/active-ports
     */
    router.get('/dev/active-ports', (req, res) => {
        const projects = projectStore.getAll();
        const ports = projects
            .filter(p => p.status === 'running' && p.port)
            .map(p => ({ port: p.port, project: p.name, pid: p.pid }));
        res.json({ success: true, ports });
    });

    router.get('/dev/test-route', (req, res) => {
        res.json({ success: true, message: 'test route works' });
    });

    /**
     * Kill process on port (Windows)
     * POST /api/dev/kill-port
     */
    router.post('/dev/kill-port', (req, res) => {
        const { exec } = require('child_process');
        const os = require('os');
        const { port } = req.body;
        if (!port) return res.json({ success: false, error: 'No port provided' });

        const platform = os.platform();
        let cmd;
        if (platform === 'win32') {
            cmd = `for /f "tokens=5" %a in ('netstat -ano ^| findstr :${port} ^| findstr LISTENING') do taskkill /F /PID %a`;
        } else {
            cmd = `lsof -ti :${port} | xargs kill -9`;
        }

        exec(cmd, { timeout: 10000 }, (err) => {
            if (err) return res.json({ success: false, error: err.message });
            res.json({ success: true });
        });
    });

    /**
     * Execute command in terminal (SANITIZED)
     * POST /api/terminal/exec
     *
     * Security: Command injection prevention via allowlist approach
     */
    router.post('/terminal/exec', (req, res) => {
        const { exec } = require('child_process');
        const os = require('os');
        const { command, cwd } = req.body;

        if (!command || !command.trim()) {
            return res.json({ success: false, error: 'No command provided' });
        }

        const workDir = cwd && cwd !== '.' ? cwd : os.homedir();

        // ALLOWLIST APPROACH: Only allow safe chars for commands
        // Allows: alphanumeric, spaces, dashes, dots, underscores, slashes, colons, @ (for npm), = (for env vars)
        const sanitizedCommand = command.trim();
        if (!/^[\w\s\-./:=@+,]+$/.test(sanitizedCommand)) {
            return res.json({ success: false, error: 'Invalid command characters detected' });
        }

        if (!sanitizedCommand || sanitizedCommand.length > 1000) {
            return res.json({ success: false, error: 'Invalid command' });
        }

        // Use spawn instead of shell for better isolation
        const { spawn } = require('child_process');
        const isWin = os.platform() === 'win32';

        const child = spawn(
            isWin ? 'cmd.exe' : '/bin/sh',
            isWin ? ['/c', sanitizedCommand] : ['-c', sanitizedCommand],
            {
                cwd: workDir,
                timeout: 30000,
                env: { ...process.env, FORCE_COLOR: '0' },
                stdio: ['pipe', 'pipe', 'pipe']
            }
        );

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (data) => {
            stdout += data.toString();
            if (stdout.length > 1024 * 1024) {
                child.kill();
                stdout = stdout.slice(0, 1024 * 1024) + '\n[OUTPUT TRUNCATED]';
            }
        });

        child.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        child.on('close', (code) => {
            res.json({
                success: code === 0,
                stdout: stdout || '',
                stderr: stderr || '',
                error: code !== 0 ? `Exit code: ${code}` : null,
                code
            });
        });

        child.on('error', (error) => {
            res.json({
                success: false,
                stdout: stdout || '',
                stderr: stderr || '',
                error: error.message,
                code: -1
            });
        });
    });

    return router;
};
