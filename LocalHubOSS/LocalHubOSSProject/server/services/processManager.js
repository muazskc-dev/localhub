/**
 * ProcessManager Service
 *
 * Manages lifecycle of child processes for development servers.
 * Handles spawn, kill, restart, and monitoring.
 */

const { spawn, exec } = require('child_process');
const fs = require('fs').promises;
const path = require('path');
const events = require('events');

class ProcessManager extends events.EventEmitter {
    constructor(projectStore, portManager, logManager) {
        super();
        this.projectStore = projectStore;
        this.portManager = portManager;
        this.logManager = logManager;

        // Map of projectId -> ProcessInfo
        this.processes = new Map();

        // Active connections for SSE
        this.connections = new Set();

        this.logger = {
            info: (msg, ...args) => console.log(`[ProcessManager] ${msg}`, ...args),
            error: (msg, ...args) => console.error(`[ProcessManager] ERROR: ${msg}`, ...args),
            warn: (msg, ...args) => console.warn(`[ProcessManager] WARN: ${msg}`, ...args)
        };
    }

    /**
     * Start a project's development server
     * @param {string} projectId - Project ID
     * @param {Object} options - Start options
     * @returns {Promise<Object>} Start result
     */
    async start(projectId, options = {}) {
        const project = this.projectStore.get(projectId);
        if (!project) {
            throw new Error(`Project not found: ${projectId}`);
        }

        // Check if already running
        if (this.processes.has(projectId)) {
            const existing = this.processes.get(projectId);
            if (existing.status === 'running') {
                throw new Error(`Project ${project.name} is already running`);
            }
        }

        try {
            // Check if project directory exists
            try {
                await fs.access(project.path);
            } catch {
                throw new Error(`Project path does not exist: ${project.path}`);
            }

            // Get port - use assigned or find available
            let port = project.port;
            if (!port) {
                port = await this.portManager.findAvailable(project.preferredPort || 3000);
            }

            // Check port availability
            const isAvailable = await this.portManager.isAvailable(port);
            if (!isAvailable) {
                this.logger.warn(`Port ${port} is in use, finding alternative...`);
                port = await this.portManager.findAvailable(3000);
            }

            // Reserve port
            await this.portManager.reserve(port, projectId);

            // Build command
            const command = this.getCommand(project.framework, project.customCommand);
            const cwd = project.path;

            // Prepare environment
            const env = {
                ...process.env,
                PORT: port.toString(),
                NODE_ENV: 'development'
            };

            this.logger.info(`Starting ${project.name} (${project.framework}) on port ${port}`);
            this.logger.info(`Command: ${command} in ${cwd}`);

            // Sanitize command to prevent injection
            const sanitizedCmd = command.trim().replace(/[;&|`$(){}[\]<>\\]/g, '');

            // Extract script name (e.g., "npm run dev" -> ["run", "dev"])
            const cmdParts = sanitizedCmd.split(/\s+/);
            let npmArgs = cmdParts;

            // If just a script name like "dev", convert to "npm run dev"
            if (cmdParts.length === 1) {
                npmArgs = ['run', cmdParts[0]];
            } else if (cmdParts[0] === 'npm' && cmdParts[1] !== 'run') {
                npmArgs = ['run', ...cmdParts.slice(1)];
            }

            // Spawn process - never use shell option to prevent injection
            const child = spawn('npm', npmArgs, {
                cwd,
                env,
                shell: false, // Security: disabled to prevent command injection
                stdio: ['pipe', 'pipe', 'pipe']
            });

            const processInfo = {
                id: projectId,
                pid: child.pid,
                port,
                status: 'starting',
                startTime: Date.now(),
                child,
                logs: []
            };

            this.processes.set(projectId, processInfo);

            // Attach event handlers
            this.attachProcessHandlers(projectId, child);

            // Update project
            project.port = port;
            project.status = 'running';
            this.projectStore.save();

            return {
                success: true,
                projectId,
                pid: child.pid,
                port,
                url: `http://localhost:${port}`,
                command,
                cwd
            };

        } catch (error) {
            this.logger.error(`Failed to start ${project.name}:`, error.message);
            this.emit('error', { projectId, error: error.message });
            throw error;
        }
    }

    /**
     * Stop a running project
     * @param {string} projectId - Project ID
     * @returns {Promise<Object>} Stop result
     */
    async stop(projectId) {
        const processInfo = this.processes.get(projectId);
        const project = this.projectStore.get(projectId);

        if (!processInfo) {
            // Project might not be in our processes map but might need cleanup
            if (project) {
                project.status = 'stopped';
                project.port = null;
                this.projectStore.save();
            }
            return { success: true, projectId, message: 'Not running' };
        }

        try {
            processInfo.status = 'stopping';
            this.emit('status', { projectId, status: 'stopping' });

            // Kill process
            if (!processInfo.child.killed) {
                processInfo.child.kill('SIGTERM');

                // Wait for graceful shutdown
                await new Promise((resolve) => {
                    setTimeout(resolve, 2000);
                });

                // Force kill if still running
                if (!processInfo.child.killed) {
                    processInfo.child.kill('SIGKILL');
                }
            }

            // Release port
            if (processInfo.port) {
                await this.portManager.release(processInfo.port);
            }

            // Clean up
            processInfo.child.stdout?.removeAllListeners();
            processInfo.child.stderr?.removeAllListeners();
            processInfo.child.removeAllListeners('exit');

            this.processes.delete(projectId);

            // Update project
            if (project) {
                project.status = 'stopped';
                project.port = null;
                this.projectStore.save();
            }

            this.logger.info(`Stopped ${project?.name || projectId}`);

            this.emit('stopped', { projectId, exitCode: processInfo.child.exitCode });

            return {
                success: true,
                projectId,
                exitCode: processInfo.child.exitCode
            };

        } catch (error) {
            this.logger.error(`Failed to stop ${projectId}:`, error.message);
            this.emit('error', { projectId, error: error.message });
            throw error;
        }
    }

    /**
     * Restart a project
     * @param {string} projectId - Project ID
     * @returns {Promise<Object>} Start result
     */
    async restart(projectId) {
        await this.stop(projectId);
        return this.start(projectId);
    }

    /**
     * Stop all running projects
     * @returns {Promise<void>}
     */
    async stopAll() {
        const promises = [];
        for (const projectId of this.processes.keys()) {
            promises.push(this.stop(projectId).catch(err => {
                this.logger.error(`Error stopping ${projectId}:`, err.message);
            }));
        }
        await Promise.all(promises);
        this.logger.info('All processes stopped');
    }

    /**
     * Get process status
     * @param {string} projectId - Project ID
     * @returns {Object} Process status
     */
    getStatus(projectId) {
        const processInfo = this.processes.get(projectId);
        const project = this.projectStore.get(projectId);

        if (!processInfo) {
            return {
                projectId,
                status: project?.status || 'stopped',
                running: false
            };
        }

        return {
            projectId,
            pid: processInfo.pid,
            port: processInfo.port,
            status: processInfo.status,
            running: processInfo.status === 'running',
            startTime: processInfo.startTime,
            uptime: Date.now() - processInfo.startTime,
            logs: processInfo.logs.slice(-100) // Last 100 logs
        };
    }

    /**
     * Get all running processes
     * @returns {Array} List of process statuses
     */
    getAll() {
        const result = [];
        for (const [projectId, processInfo] of this.processes) {
            result.push(this.getStatus(projectId));
        }
        return result;
    }

    /**
     * Get command based on framework
     * @param {string} framework - Framework name
     * @param {string} customCommand - Custom command (if any)
     * @returns {string} Command to run
     */
    getCommand(framework, customCommand) {
        if (customCommand) return customCommand;

        const commands = {
            'React': 'npm run dev',
            'Next.js': 'npm run dev',
            'Vue': 'npm run dev',
            'Vite': 'npm run dev',
            'Node.js': 'npm start',
            'Flutter': 'flutter run -d chrome',
            'Nuxt': 'npm run dev',
            'Svelte': 'npm run dev',
            'Angular': 'npm start',
            'Remix': 'npm run dev'
        };

        return commands[framework] || 'npm run dev';
    }

    /**
     * Attach event handlers to child process
     * @param {string} projectId - Project ID
     * @param {ChildProcess} child - Child process
     */
    attachProcessHandlers(projectId, child) {
        const processInfo = this.processes.get(projectId);

        // stdout handler
        child.stdout.on('data', (data) => {
            const text = data.toString();
            this.logManager.add(projectId, {
                type: 'stdout',
                content: text,
                timestamp: Date.now()
            });

            // Try to detect port from output
            this.detectPort(projectId, text);

            this.emit('log', { projectId, data: text, type: 'stdout' });
        });

        // stderr handler
        child.stderr.on('data', (data) => {
            const text = data.toString();
            this.logManager.add(projectId, {
                type: 'stderr',
                content: text,
                timestamp: Date.now()
            });

            this.emit('error', { projectId, data: text, type: 'stderr' });
        });

        // Exit handler
        child.on('exit', (code, signal) => {
            this.logger.info(`Process ${projectId} exited with code ${code}, signal ${signal}`);

            processInfo.status = 'stopped';

            // Release port on unexpected exit
            if (processInfo.port) {
                this.portManager.release(processInfo.port);
            }

            // Update project
            const project = this.projectStore.get(projectId);
            if (project) {
                project.status = 'stopped';
                this.projectStore.save();
            }

            this.emit('exit', { projectId, code, signal });
            this.processes.delete(projectId);
        });

        // Error handler
        child.on('error', (error) => {
            this.logger.error(`Process ${projectId} error:`, error.message);
            this.logManager.add(projectId, {
                type: 'error',
                content: `Process error: ${error.message}`,
                timestamp: Date.now()
            });
            this.emit('error', { projectId, error: error.message });
        });

        // Mark as running after a short delay (process started successfully)
        setTimeout(() => {
            if (this.processes.has(projectId)) {
                this.processes.get(projectId).status = 'running';
                this.emit('started', { projectId, pid: child.pid });
            }
        }, 1000);
    }

    /**
     * Detect port from process output
     * @param {string} projectId - Project ID
     * @param {string} text - Output text
     */
    detectPort(projectId, text) {
        const patterns = [
            /localhost:(\d{4,5})/gi,
            /127\.0\.0\.1:(\d{4,5})/gi,
            /http:\/\/localhost:(\d{4,5})/gi,
            /listening on.*?(\d{4,5})/gi,
            /port.*?(\d{4,5})/gi,
            /Server running on.*?(\d{4,5})/gi,
            /Ready on.*?(\d{4,5})/gi,
            /started on.*?(\d{4,5})/gi
        ];

        for (const pattern of patterns) {
            const match = pattern.exec(text);
            if (match) {
                const port = parseInt(match[1], 10);
                const processInfo = this.processes.get(projectId);
                const project = this.projectStore.get(projectId);

                if (processInfo && port !== processInfo.port) {
                    // Port changed, update
                    this.logger.info(`Port detected: ${port} (was ${processInfo.port})`);
                    processInfo.port = port;

                    if (project) {
                        project.port = port;
                        this.projectStore.save();
                    }

                    this.emit('port', { projectId, port });
                    break;
                }
            }
        }
    }

    /**
     * Cleanup all processes
     */
    cleanup() {
        for (const [projectId, processInfo] of this.processes) {
            try {
                if (!processInfo.child.killed) {
                    processInfo.child.kill('SIGKILL');
                }
            } catch (e) {
                // Ignore errors during cleanup
            }
        }
        this.processes.clear();
    }
}

module.exports = { ProcessManager };
