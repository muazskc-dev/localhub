import { spawn, ChildProcess, SpawnOptions } from 'child_process';
import { EventEmitter } from 'events';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'net';
import treeKill from 'tree-kill';

// Static port management
const usedPorts = new Set<number>();

async function checkPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
      .once('error', () => resolve(true))
      .once('listening', () => {
        server.close();
        resolve(false);
      })
      .listen(port);
  });
}

async function findAvailablePort(min: number = 3000, max: number = 9000): Promise<number> {
  for (let port = min; port <= max; port++) {
    if (!usedPorts.has(port) && !(await checkPort(port))) {
      usedPorts.add(port);
      return port;
    }
  }
  throw new Error(`No available ports in range ${min}-${max}`);
}

function releasePort(port: number) {
  usedPorts.delete(port);
}

export interface ProcessInfo {
  projectId: string;
  child: ChildProcess;
  pid: number;
  port: number;
  status: 'starting' | 'running' | 'stopped' | 'error';
  startTime: number;
}

export interface LogEntry {
  type: 'stdout' | 'stderr' | 'exit';
  data: string;
  timestamp: number;
}

export class ProcessManager extends EventEmitter {
  private processes: Map<string, ProcessInfo> = new Map();
  private wss: WebSocketServer;
  private logBuffers: Map<string, LogEntry[]> = new Map();
  private readonly MAX_BUFFER_SIZE = 2000;

  constructor(wss: WebSocketServer) {
    super();
    this.wss = wss;
    this.setupWebSocket();
  }

  private setupWebSocket() {
    this.wss.on('connection', (ws: WebSocket) => {
      let currentProjectId: string | null = null;

      ws.on('message', (data: Buffer) => {
        try {
          const message = JSON.parse(data.toString());
          if (message.type === 'subscribe' && message.projectId) {
            currentProjectId = message.projectId;
            this.sendBufferedLogs(ws, message.projectId);
          } else if (message.type === 'terminal_input' && currentProjectId) {
            this.sendInput(currentProjectId, message.data);
          } else if (message.type === 'terminal_resize' && currentProjectId) {
            this.resizeTerminal(currentProjectId, message.cols, message.rows);
          }
        } catch (e) {
          console.error('WS message error:', e);
        }
      });

      ws.on('close', () => {
        if (currentProjectId) {
          this.removeLogBuffer(currentProjectId);
        }
      });
    });
  }

  private sendBufferedLogs(ws: WebSocket, projectId: string) {
    const buffer = this.logBuffers.get(projectId);
    if (buffer) {
      for (const log of buffer) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'log', logType: log.type, data: log.data, timestamp: log.timestamp }));
        }
      }
    }
  }

  private addLog(projectId: string, type: 'stdout' | 'stderr' | 'exit', data: string) {
    const buffer = this.logBuffers.get(projectId) || [];

    // Truncate very long lines to prevent memory issues
    const truncatedData = data.length > 10000 ? data.substring(0, 10000) + '... [truncated]' : data;

    const entry: LogEntry = { type, data: truncatedData, timestamp: Date.now() };
    buffer.push(entry);

    // Keep buffer size limited
    while (buffer.length > this.MAX_BUFFER_SIZE) {
      buffer.shift();
    }

    this.logBuffers.set(projectId, buffer);

    // Broadcast to all connected clients
    this.wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: 'log', projectId, logType: entry.type, data: entry.data, timestamp: entry.timestamp }));
      }
    });
  }

  private removeLogBuffer(projectId: string) {
    this.logBuffers.delete(projectId);
  }

  async start(project: {
    id: string;
    path: string;
    devCommand: string;
    framework: string;
    port?: number | null;
    packageManager?: string;
  }): Promise<{ pid: number; port: number }> {
    const targetPort = project.port || await findAvailablePort(3000, 9000);
    const env = {
      ...process.env,
      PORT: targetPort.toString(),
      NODE_ENV: 'development',
      FORCE_COLOR: '1'
    };

    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'cmd.exe' : '/bin/bash';
    const shellArgs = isWindows ? ['/c'] : ['-c'];

    let command = project.devCommand;
    if (command.includes('{port}')) {
      command = command.replace('{port}', targetPort.toString());
    }

    const fullCommand = shellArgs.concat(command).join(' ');

    const options: SpawnOptions = {
      cwd: project.path,
      env,
      shell: false,
      windowsHide: true
    };

    return new Promise((resolve, reject) => {
      const child = spawn(shell, shellArgs.concat(fullCommand), options);

      // Handle stdout
      child.stdout?.on('data', (data: Buffer) => {
        this.addLog(project.id, 'stdout', data.toString());
      });

      // Handle stderr
      child.stderr?.on('data', (data: Buffer) => {
        this.addLog(project.id, 'stderr', data.toString());
      });

      // Handle spawn errors
      child.on('error', (error) => {
        this.addLog(project.id, 'stderr', `Error: ${error.message}`);
        this.processes.delete(project.id);
        releasePort(targetPort);
        reject(error);
      });

      // Handle exit
      child.on('exit', (code, signal) => {
        const exitCode = code ?? (signal ? 1 : 0);
        this.addLog(project.id, 'exit', `Process exited with code ${exitCode}${signal ? ` (signal: ${signal})` : ''}`);
        this.processes.delete(project.id);
        releasePort(targetPort);
        this.emit('exit', project.id, exitCode);
      });

      if (child.pid) {
        const processInfo: ProcessInfo = {
          projectId: project.id,
          child,
          pid: child.pid,
          port: targetPort,
          status: 'starting',
          startTime: Date.now()
        };
        this.processes.set(project.id, processInfo);

        // Wait for the dev server to be ready
        this.waitForServer(targetPort, 30000)
          .then(() => {
            const proc = this.processes.get(project.id);
            if (proc) {
              proc.status = 'running';
              this.emit('ready', project.id, targetPort);
              resolve({ pid: child.pid!, port: targetPort });
            }
          })
          .catch(() => {
            // Server didn't start in time, but process is running
            const proc = this.processes.get(project.id);
            if (proc) {
              proc.status = 'running';
              this.emit('ready', project.id, targetPort);
              resolve({ pid: child.pid!, port: targetPort });
            }
          });
      } else {
        releasePort(targetPort);
        reject(new Error('Failed to spawn process'));
      }
    });
  }

  private async waitForServer(port: number, timeout: number): Promise<void> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      try {
        const response = await fetch(`http://localhost:${port}`);
        if (response.ok) return;
      } catch {}
      await new Promise(r => setTimeout(r, 500));
    }
    throw new Error('Server did not start');
  }

  stop(projectId: string): boolean {
    const processInfo = this.processes.get(projectId);
    if (!processInfo) return false;

    try {
      treeKill(processInfo.pid, 'SIGTERM', (err) => {
        if (err) {
          console.error('Kill error:', err);
          // Try force kill on Windows
          if (process.platform === 'win32') {
            spawn('taskkill', ['/F', '/PID', processInfo.pid.toString()]);
          }
        }
      });

      this.addLog(projectId, 'exit', 'Process stopped by user');
      this.processes.delete(projectId);
      releasePort(processInfo.port);
      this.emit('exit', projectId, 0);
      return true;
    } catch (error) {
      console.error('Stop error:', error);
      return false;
    }
  }

  sendInput(projectId: string, data: string) {
    const processInfo = this.processes.get(projectId);
    if (processInfo?.child?.stdin?.writable) {
      processInfo.child.stdin.write(data);
    }
  }

  resizeTerminal(projectId: string, cols: number, rows: number) {
    const processInfo = this.processes.get(projectId);
    if (processInfo?.child?.stdout) {
      processInfo.child.stdout.emit('resize', cols, rows);
    }
  }

  async runScript(project: {
    id: string;
    path: string;
    framework: string;
    packageManager?: string;
  }, script: string) {
    const pm = project.packageManager || 'npm';
    const command = `${pm} run ${script}`;
    return this.start({ ...project, devCommand: command });
  }

  getProcess(projectId: string): ProcessInfo | undefined {
    return this.processes.get(projectId);
  }

  getAllProcesses(): ProcessInfo[] {
    return Array.from(this.processes.values());
  }

  isRunning(projectId: string): boolean {
    const proc = this.processes.get(projectId);
    return proc?.status === 'running' || proc?.status === 'starting';
  }

  cleanup() {
    for (const [id, proc] of this.processes) {
      this.stop(id);
    }
    this.processes.clear();
    this.logBuffers.clear();
  }
}

export const createProcessManager = (wss: WebSocketServer) => new ProcessManager(wss);
