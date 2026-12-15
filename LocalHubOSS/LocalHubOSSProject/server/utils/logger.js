/**
 * Logger Utility
 *
 * Simple timestamped logging for LocalHub
 */

const fs = require('fs');
const path = require('path');

class Logger {
    constructor(module = 'App') {
        this.module = module;
        this.logPath = path.join(process.cwd(), 'data', 'logs');

        // Ensure logs directory exists
        try {
            fs.mkdirSync(this.logPath, { recursive: true });
        } catch (e) {
            // Ignore
        }
    }

    format(level, message, ...args) {
        const timestamp = new Date().toISOString();
        const prefix = `[${timestamp}] [${level.padEnd(5)}] [${this.module}]`;

        if (args.length > 0) {
            return `${prefix} ${message} ${args.map(a =>
                typeof a === 'object' ? JSON.stringify(a) : a
            ).join(' ')}`;
        }

        return `${prefix} ${message}`;
    }

    info(message, ...args) {
        console.log(this.format('INFO', message, ...args));
        this.write('info', message, ...args);
    }

    warn(message, ...args) {
        console.warn(this.format('WARN', message, ...args));
        this.write('warn', message, ...args);
    }

    error(message, ...args) {
        console.error(this.format('ERROR', message, ...args));
        this.write('error', message, ...args);
    }

    debug(message, ...args) {
        if (process.env.DEBUG) {
            console.log(this.format('DEBUG', message, ...args));
        }
        this.write('debug', message, ...args);
    }

    write(level, message, ...args) {
        try {
            const today = new Date().toISOString().split('T')[0];
            const logFile = path.join(this.logPath, `${today}.log`);
            const entry = this.format(level.toUpperCase(), message, ...args) + '\n';

            fs.appendFileSync(logFile, entry);
        } catch (e) {
            // Ignore logging errors
        }
    }
}

module.exports = { Logger };
