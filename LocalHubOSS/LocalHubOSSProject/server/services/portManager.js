/**
 * PortManager Service
 *
 * Handles port allocation, conflict detection, and port scanning.
 * Manages a pool of reserved ports for development servers.
 *
 * Thread-safe implementation using atomic check-and-reserve pattern.
 */

const net = require('net');

class PortManager {
    constructor(options = {}) {
        // Port range configuration
        this.minPort = options.minPort || 3000;
        this.maxPort = options.maxPort || 9999;

        // Reserved ports (common services)
        this.reservedPorts = new Set([
            80,     // HTTP
            443,    // HTTPS
            22,     // SSH
            3306,   // MySQL
            5432,   // PostgreSQL
            6379,   // Redis
            27017,  // MongoDB
            9200,   // Elasticsearch
            8529,   // ArangoDB
        ]);

        // Reserved by LocalHub (projectId -> port) - ATOMIC operations
        this.reserved = new Map();

        // Recently released ports (to avoid immediate reuse)
        this.cooldown = new Map();
        this.cooldownTime = 5000; // 5 seconds

        // Mutex for atomic port allocation
        this._allocating = false;
        this._allocQueue = [];

        this.logger = {
            info: (msg, ...args) => console.log(`[PortManager] ${msg}`, ...args),
            warn: (msg, ...args) => console.warn(`[PortManager] WARN: ${msg}`, ...args),
            error: (msg, ...args) => console.error(`[PortManager] ERROR: ${msg}`, ...args)
        };
    }

    /**
     * Check if a port is available (not in use by anyone)
     * Note: For atomic allocation, use findAndReserve() instead
     * @param {number} port - Port number
     * @returns {Promise<boolean>} True if available
     */
    async isAvailable(port) {
        // Check if reserved by us
        if (this.reserved.has(port)) {
            return false;
        }

        // Check if in cooldown
        if (this.cooldown.has(port)) {
            return false;
        }

        // Check if reserved ports (database, services, etc.)
        if (this.reservedPorts.has(port)) {
            return false;
        }

        // Check if port is actually in use on the network
        return this._checkPortAvailable(port);
    }

    /**
     * ATOMIC: Find AND reserve an available port in one operation
     * This prevents race conditions when multiple projects start simultaneously
     *
     * @param {number} preferredPort - Preferred port number
     * @param {string} projectId - Project ID to reserve for
     * @returns {Promise<number>} Reserved port number
     */
    async findAndReserve(preferredPort, projectId) {
        // Wait for any ongoing allocation to complete (mutex pattern)
        while (this._allocating) {
            await new Promise(r => setTimeout(r, 10));
        }
        this._allocating = true;

        try {
            // Clean up cooldown ports first
            this.cleanupCooldown();

            // ATOMIC CHECK-AND-RESERVE for preferred port
            if (await this._tryReserve(preferredPort, projectId)) {
                this.logger.info(`Reserved preferred port ${preferredPort} for ${projectId}`);
                return preferredPort;
            }

            // ATOMIC CHECK-AND-RESERVE for range scan
            for (let port = this.minPort; port <= this.maxPort; port++) {
                if (await this._tryReserve(port, projectId)) {
                    this.logger.info(`Found and reserved port ${port} for ${projectId}`);
                    return port;
                }
            }

            throw new Error(`No available ports in range ${this.minPort}-${this.maxPort}`);
        } finally {
            this._allocating = false;
        }
    }

    /**
     * Internal: Try to reserve a port atomically
     * Returns true if reserved, false if port is not available
     * @private
     */
    async _tryReserve(port, projectId) {
        // First check all conditions synchronously
        if (this.reserved.has(port)) return false;
        if (this.cooldown.has(port)) return false;
        if (this.reservedPorts.has(port)) return false;

        // Then do async port availability check
        const isAvailable = await this._checkPortAvailable(port);
        if (!isAvailable) return false;

        // CRITICAL: Reserve immediately after check, before anyone else can
        // This is the atomic "check-and-set" pattern
        this.reserved.set(port, projectId);
        return true;
    }

    /**
     * Check if a port is actually available on the network
     * @private
     */
    async _checkPortAvailable(port) {
        return new Promise((resolve) => {
            const server = net.createServer();
            server.once('error', () => resolve(false));
            server.once('listening', () => {
                server.close(() => resolve(true));
            });
            server.listen(port, '127.0.0.1');
        });
    }

    /**
     * Reserve a port for a project (standalone - use findAndReserve for atomic operation)
     * @param {number} port - Port number
     * @param {string} projectId - Project ID
     */
    async reserve(port, projectId) {
        if (this.reserved.has(port)) {
            const existing = this.reserved.get(port);
            if (existing !== projectId) {
                throw new Error(`Port ${port} is already reserved for ${existing}`);
            }
            return; // Already reserved for this project
        }

        const available = await this._checkPortAvailable(port);
        if (!available) {
            throw new Error(`Port ${port} is not available`);
        }

        this.reserved.set(port, projectId);
        this.logger.info(`Reserved port ${port} for ${projectId}`);
    }

    /**
     * Release a port
     * @param {number} port - Port number
     */
    async release(port) {
        const projectId = this.reserved.get(port);
        if (projectId) {
            this.reserved.delete(port);

            // Add to cooldown to prevent immediate reuse
            this.cooldown.set(port, Date.now());
            this.logger.info(`Released port ${port}`);
        }
    }

    /**
     * Get all reserved ports
     * @returns {Array} List of reserved ports
     */
    getReserved() {
        const result = [];
        for (const [port, projectId] of this.reserved) {
            result.push({ port, projectId });
        }
        return result;
    }

    /**
     * Get port for a project
     * @param {string} projectId - Project ID
     * @returns {number|null} Reserved port or null
     */
    getForProject(projectId) {
        for (const [port, pid] of this.reserved) {
            if (pid === projectId) {
                return port;
            }
        }
        return null;
    }

    /**
     * Scan and list all ports in use (cached for performance)
     * @returns {Promise<Array>} List of ports in use
     */
    async scanPorts() {
        // Use cache if recent (within 30 seconds)
        if (this._scanCache && Date.now() - this._scanCacheTime < 30000) {
            return this._scanCache;
        }

        const { createServer } = require('net');
        const inUse = [];

        // Batch check ports using connection pooling
        const batchSize = 50;
        for (let port = this.minPort; port <= this.maxPort; port += batchSize) {
            const batch = [];
            for (let p = port; p < Math.min(port + batchSize, this.maxPort + 1); p++) {
                if (this.reserved.has(p) || this.cooldown.has(p)) {
                    // Skip reserved/cooldown ports
                    inUse.push({
                        port: p,
                        available: false,
                        reserved: this.reserved.has(p),
                        projectId: this.reserved.get(p) || null
                    });
                } else {
                    batch.push(p);
                }
            }

            // Check remaining batch concurrently
            const results = await Promise.all(
                batch.map(p => new Promise(resolve => {
                    const server = createServer();
                    server.once('error', () => {
                        // Port in use
                        resolve({ port: p, inUse: true });
                    });
                    server.once('listening', () => {
                        server.close();
                        resolve({ port: p, inUse: false });
                    });
                    server.listen(p, '127.0.0.1');
                }))
            );

            results.forEach(r => {
                if (r.inUse) {
                    inUse.push({ port: r.port, available: false, reserved: false, projectId: null });
                }
            });
        }

        // Cache the result
        this._scanCache = inUse;
        this._scanCacheTime = Date.now();

        return inUse;
    }

    /**
     * Clean up expired cooldown ports
     */
    cleanupCooldown() {
        const now = Date.now();
        for (const [port, timestamp] of this.cooldown) {
            if (now - timestamp > this.cooldownTime) {
                this.cooldown.delete(port);
            }
        }
    }

    /**
     * Force release a port (admin function)
     * @param {number} port - Port number
     */
    forceRelease(port) {
        this.reserved.delete(port);
        this.cooldown.delete(port);
        this.logger.info(`Force released port ${port}`);
    }

    /**
     * Release all ports for a project
     * @param {string} projectId - Project ID
     */
    releaseForProject(projectId) {
        const portsToRelease = [];
        for (const [port, pid] of this.reserved) {
            if (pid === projectId) {
                portsToRelease.push(port);
            }
        }

        for (const port of portsToRelease) {
            this.release(port);
        }

        return portsToRelease;
    }

    /**
     * Get port statistics
     * @returns {Object} Port usage statistics
     */
    getStats() {
        this.cleanupCooldown();

        return {
            total: this.maxPort - this.minPort + 1,
            reserved: this.reserved.size,
            inCooldown: this.cooldown.size,
            reservedPorts: Array.from(this.reservedPorts),
            range: {
                min: this.minPort,
                max: this.maxPort
            }
        };
    }
}

module.exports = { PortManager };
