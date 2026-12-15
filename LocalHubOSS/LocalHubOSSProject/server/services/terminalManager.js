/**
 * Terminal Manager Service
 * Simple terminal using system commands
 */

const { exec } = require('child_process');
const os = require('os');

class TerminalManager {
    constructor() {
        this.terminals = new Map();
    }

    openTerminal(projectId, projectPath) {
        const cwd = projectPath && projectPath !== '.' ? projectPath : os.homedir();
        const platform = os.platform();

        try {
            if (platform === 'win32') {
                // Open PowerShell in the project folder
                exec(`powershell -Command "cd '${cwd}'; Start-Process powershell"`, (err) => {
                    if (err) console.error('Failed to open terminal:', err);
                });
            } else if (platform === 'darwin') {
                exec(`open -a Terminal "${cwd}"`, (err) => {
                    if (err) console.error('Failed to open terminal:', err);
                });
            } else {
                exec(`x-terminal-emulator -e "cd '${cwd}'"`, (err) => {
                    if (err) console.error('Failed to open terminal:', err);
                });
            }
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    killTerminal(projectId) {
        this.terminals.delete(projectId);
    }

    getTerminalStatus(projectId) {
        return this.terminals.has(projectId);
    }

    killAll() {
        this.terminals.clear();
    }
}

module.exports = { TerminalManager };
