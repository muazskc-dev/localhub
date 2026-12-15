"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.portScanner = void 0;
exports.findAvailablePort = findAvailablePort;
exports.checkPort = checkPort;
exports.releasePort = releasePort;
const net_1 = require("net");
const child_process_1 = require("child_process");
const util_1 = require("util");
const execAsync = (0, util_1.promisify)(child_process_1.exec);
// Static port management
const usedPorts = new Set();
async function checkPort(port) {
    return new Promise((resolve) => {
        const server = (0, net_1.createServer)()
            .once('error', () => resolve(true))
            .once('listening', () => {
            server.close();
            resolve(false);
        })
            .listen(port);
    });
}
async function findAvailablePort(min = 3000, max = 9000) {
    for (let port = min; port <= max; port++) {
        if (!usedPorts.has(port) && !(await checkPort(port))) {
            usedPorts.add(port);
            return port;
        }
    }
    throw new Error(`No available ports in range ${min}-${max}`);
}
function releasePort(port) {
    usedPorts.delete(port);
}
async function killProcessOnPort(port) {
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
        }
        else {
            const { stdout } = await execAsync(`lsof -ti:${port}`);
            const pids = stdout.trim().split('\n').filter(Boolean);
            for (const pid of pids) {
                await execAsync(`kill -9 ${pid}`);
            }
        }
        usedPorts.delete(port);
        return true;
    }
    catch {
        return false;
    }
}
function getPortInfo(port) {
    return { port, inUse: usedPorts.has(port) };
}
// Export functions and singleton for compatibility
exports.portScanner = {
    findAvailablePort,
    checkPort,
    releasePort,
    killProcessOnPort,
    getPortInfo
};
//# sourceMappingURL=portScanner.js.map