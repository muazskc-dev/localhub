import { createServer } from 'net';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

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

async function killProcessOnPort(port: number): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execAsync(`netstat -ano | findstr :${port}`);
      const lines = stdout.trim().split('\n');
      for (const line of lines) {
        if (line.includes('LISTENING')) {
          const parts = line.trim().split(/\s+/);
          const pid = parts[parts.length - 1];
          if (pid && pid !== '0') {
            await execAsync(`taskkill /F /PID ${pid}`);
          }
        }
      }
    } else {
      const { stdout } = await execAsync(`lsof -ti:${port}`);
      const pids = stdout.trim().split('\n').filter(Boolean);
      for (const pid of pids) {
        await execAsync(`kill -9 ${pid}`);
      }
    }
    usedPorts.delete(port);
    return true;
  } catch {
    return false;
  }
}

function getPortInfo(port: number): { port: number; inUse: boolean } {
  return { port, inUse: usedPorts.has(port) };
}

// Export functions and singleton for compatibility
export const portScanner = {
  findAvailablePort,
  checkPort,
  releasePort,
  killProcessOnPort,
  getPortInfo
};

export { findAvailablePort, checkPort, releasePort };
