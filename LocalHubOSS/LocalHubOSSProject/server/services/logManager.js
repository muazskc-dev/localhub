/**
 * LogManager Service
 *
 * Manages log streaming, buffering, and SSE (Server-Sent Events).
 * Provides real-time log updates to connected clients.
 */

const events = require('events');

class LogManager extends events.EventEmitter {
    constructor(options = {}) {
        super();

        // Max logs per project
        this.maxLogs = options.maxLogs || 1000;

        // Max log age in ms (7 days)
        this.maxAgeMs = options.maxAgeMs || 7 * 24 * 60 * 60 * 1000;

        // Log storage: projectId -> LogEntry[]
        this.logs = new Map();

        // SSE connections: projectId -> Set<response>
        this.connections = new Map();

        // SSE heartbeat interval
        this.heartbeatInterval = options.heartbeatInterval || 30000;

        this.logger = {
            info: (msg, ...args) => console.log(`[LogManager] ${msg}`, ...args),
            error: (msg, ...args) => console.error(`[LogManager] ERROR: ${msg}`, ...args)
        };

        // Start heartbeat and age-based cleanup
        this.startHeartbeat();
        this.startAgeCleanup();
    }

    /**
     * Periodic cleanup of old logs based on age
     */
    startAgeCleanup() {
        this._ageCleanup = setInterval(() => {
            const cutoff = Date.now() - this.maxAgeMs;
            let totalCleaned = 0;

            for (const [projectId, logs] of this.logs) {
                const before = logs.length;
                const cutoffIdx = logs.findIndex(l => l.timestamp >= cutoff);
                if (cutoffIdx > 0) {
                    logs.splice(0, cutoffIdx);
                } else if (cutoffIdx === 0) {
                    logs.splice(0, logs.length);
                }
                totalCleaned += before - logs.length;
            }

            if (totalCleaned > 0) {
                this.logger.info(`Cleaned ${totalCleaned} expired logs`);
            }
        }, 60 * 60 * 1000); // Run every hour
    }

    /**
     * Add a log entry for a project
     * @param {string} projectId - Project ID
     * @param {Object} entry - Log entry
     */
    add(projectId, entry) {
        if (!this.logs.has(projectId)) {
            this.logs.set(projectId, []);
        }

        const logs = this.logs.get(projectId);

        // Create standardized log entry
        const logEntry = {
            id: this.generateId(),
            timestamp: entry.timestamp || Date.now(),
            type: entry.type || 'info',
            content: entry.content || '',
            parsed: this.parseContent(entry.content)
        };

        // Add to storage
        logs.push(logEntry);

        // Trim if exceeds max
        if (logs.length > this.maxLogs) {
            logs.splice(0, logs.length - this.maxLogs);
        }

        // Emit to SSE connections
        this.broadcast(projectId, logEntry);

        // Emit event
        this.emit('log', { projectId, entry: logEntry });
    }

    /**
     * Get logs for a project
     * @param {string} projectId - Project ID
     * @param {Object} options - Query options
     * @returns {Array} Log entries
     */
    get(projectId, options = {}) {
        const logs = this.logs.get(projectId) || [];

        let result = [...logs];

        // Filter by type
        if (options.type) {
            result = result.filter(l => l.type === options.type);
        }

        // Filter by search
        if (options.search) {
            const search = options.search.toLowerCase();
            result = result.filter(l =>
                l.content.toLowerCase().includes(search)
            );
        }

        // Filter by time range
        if (options.since) {
            result = result.filter(l => l.timestamp >= options.since);
        }

        // Limit
        if (options.limit) {
            result = result.slice(-options.limit);
        }

        // Reverse (newest first)
        if (options.reverse) {
            result.reverse();
        }

        return result;
    }

    /**
     * Clear logs for a project
     * @param {string} projectId - Project ID
     */
    clear(projectId) {
        this.logs.delete(projectId);
        this.logger.info(`Cleared logs for ${projectId}`);
        this.emit('cleared', { projectId });
    }

    /**
     * Get log count for a project
     * @param {string} projectId - Project ID
     * @returns {number} Log count
     */
    count(projectId) {
        return (this.logs.get(projectId) || []).length;
    }

    /**
     * Subscribe to logs via SSE
     * @param {string} projectId - Project ID
     * @param {Object} res - Express response object
     */
    subscribe(projectId, res) {
        if (!this.connections.has(projectId)) {
            this.connections.set(projectId, new Set());
        }

        const connections = this.connections.get(projectId);
        connections.add(res);

        // Send initial logs
        const logs = this.get(projectId, { limit: 100 });
        this.send(res, 'init', { logs, count: this.count(projectId) });

        this.logger.info(`Client subscribed to logs for ${projectId} (${connections.size} subscribers)`);

        // Return unsubscribe function
        return () => {
            connections.delete(res);
            if (connections.size === 0) {
                this.connections.delete(projectId);
            }
            this.logger.info(`Client unsubscribed from ${projectId} (${connections.size} remaining)`);
        };
    }

    /**
     * Broadcast log to all subscribers
     * @param {string} projectId - Project ID
     * @param {Object} entry - Log entry
     */
    broadcast(projectId, entry) {
        const connections = this.connections.get(projectId);
        if (!connections) return;

        const deadConnections = [];

        for (const res of connections) {
            try {
                this.send(res, 'log', entry);
            } catch (err) {
                deadConnections.push(res);
            }
        }

        // Clean up dead connections
        for (const res of deadConnections) {
            connections.delete(res);
        }
    }

    /**
     * Send SSE message
     * @param {Object} res - Express response
     * @param {string} event - Event name
     * @param {Object} data - Event data
     */
    send(res, event, data) {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    }

    /**
     * Parse log content for structured data
     * @param {string} content - Raw log content
     * @returns {Object} Parsed data
     */
    parseContent(content) {
        const result = {
            level: 'info',
            url: null,
            error: null,
            warnings: [],
            info: []
        };

        // Detect log level
        if (/error|err|failed|exception/i.test(content)) {
            result.level = 'error';
        } else if (/warn|warning/i.test(content)) {
            result.level = 'warn';
        } else if (/success|ready|done|complete/i.test(content)) {
            result.level = 'success';
        }

        // Extract URLs
        const urlMatch = content.match(/https?:\/\/[^\s]+|localhost:\d+/gi);
        if (urlMatch) {
            result.url = urlMatch[0];
        }

        // Extract errors
        if (result.level === 'error') {
            const errorMatch = content.match(/(?:Error|Exception|Failed):(.+)/i);
            if (errorMatch) {
                result.error = errorMatch[1].trim();
            }
        }

        // Extract warnings
        const warningMatches = content.matchAll(/warning:?\s*(.+)/gi);
        for (const match of warningMatches) {
            result.warnings.push(match[1].trim());
        }

        // Extract info
        const infoPatterns = [
            /(?:Compiled|Built|Started|Listening|Ready)\s+(?:successfully|in\s+[\d]+\s*ms)/gi,
            /(?:✓|✔|✓)\s*(.+)/gi
        ];

        for (const pattern of infoPatterns) {
            const matches = content.match(pattern);
            if (matches) {
                result.info.push(...matches);
            }
        }

        return result;
    }

    /**
     * Generate unique ID
     * @returns {string} UUID-like ID
     */
    generateId() {
        return `log_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    /**
     * Start SSE heartbeat
     */
    startHeartbeat() {
        this.heartbeat = setInterval(() => {
            for (const [projectId, connections] of this.connections) {
                for (const res of connections) {
                    try {
                        res.write(': heartbeat\n\n');
                    } catch (err) {
                        connections.delete(res);
                    }
                }
            }
        }, this.heartbeatInterval);
    }

    /**
     * Stop heartbeat and cleanup
     */
    cleanup() {
        if (this.heartbeat) {
            clearInterval(this.heartbeat);
            this.heartbeat = null;
        }
        if (this._ageCleanup) {
            clearInterval(this._ageCleanup);
            this._ageCleanup = null;
        }

        // Close all connections
        for (const connections of this.connections.values()) {
            for (const res of connections) {
                try {
                    res.end();
                } catch (err) {
                    // Ignore
                }
            }
        }

        this.connections.clear();
        this.logs.clear();
        this.logger.info('LogManager cleaned up');
    }

    /**
     * Get connection count
     * @returns {number} Total SSE connections
     */
    getConnectionCount() {
        let count = 0;
        for (const connections of this.connections.values()) {
            count += connections.size;
        }
        return count;
    }

    /**
     * Get memory usage stats
     * @returns {Object} Stats
     */
    getStats() {
        let totalLogs = 0;
        for (const logs of this.logs.values()) {
            totalLogs += logs.length;
        }

        return {
            totalLogs,
            projectCount: this.logs.size,
            connections: this.getConnectionCount(),
            maxLogsPerProject: this.maxLogs,
            maxAgeDays: this.maxAgeMs / (24 * 60 * 60 * 1000)
        };
    }
}

module.exports = { LogManager };
