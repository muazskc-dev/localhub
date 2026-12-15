/**
 * ProjectStore Service
 *
 * Manages project persistence using JSON file storage.
 * Handles CRUD operations for projects.
 */

const fs = require('fs').promises;
const path = require('path');

class ProjectStore {
    constructor(options = {}) {
        this.filePath = options.filePath || path.join(process.cwd(), 'data', 'projects.json');
        this.projects = new Map();
        this.initialized = false;
        this.logger = {
            info: (msg, ...args) => console.log(`[ProjectStore] ${msg}`, ...args),
            error: (msg, ...args) => console.error(`[ProjectStore] ERROR: ${msg}`, ...args)
        };
    }

    /**
     * Initialize store - load from disk
     */
    async init() {
        if (this.initialized) return;

        try {
            // Ensure data directory exists
            const dir = path.dirname(this.filePath);
            await fs.mkdir(dir, { recursive: true });

            // Try to load existing data
            try {
                const data = await fs.readFile(this.filePath, 'utf-8');
                const parsed = JSON.parse(data);

                for (const project of parsed) {
                    this.projects.set(project.id, project);
                }

                this.logger.info(`Loaded ${this.projects.size} projects from disk`);
            } catch {
                // File doesn't exist - start fresh
                this.logger.info('Starting with empty project store');
                await this.save();
            }

            this.initialized = true;
        } catch (error) {
            this.logger.error('Failed to initialize:', error.message);
            throw error;
        }
    }

    /**
     * Save projects to disk
     */
    async save() {
        try {
            const data = JSON.stringify(this.toArray(), null, 2);
            await fs.writeFile(this.filePath, data, 'utf-8');
            this.logger.info(`Saved ${this.projects.size} projects`);
        } catch (error) {
            this.logger.error('Failed to save:', error.message);
            throw error;
        }
    }

    /**
     * Add a new project
     * @param {Object} project - Project data
     * @returns {Object} Created project
     */
    async add(project) {
        await this.init();

        // Generate ID if not provided
        if (!project.id) {
            project.id = this.generateId(project.name);
        }

        // Set defaults
        project.createdAt = project.createdAt || Date.now();
        project.updatedAt = Date.now();
        project.status = project.status || 'stopped';
        project.favorite = project.favorite || false;

        this.projects.set(project.id, project);
        await this.save();

        this.logger.info(`Added project: ${project.name} (${project.id})`);
        return project;
    }

    /**
     * Get a project by ID
     * @param {string} id - Project ID
     * @returns {Object|null} Project or null
     */
    get(id) {
        return this.projects.get(id) || null;
    }

    /**
     * Get all projects
     * @param {Object} options - Query options
     * @returns {Array} Projects
     */
    getAll(options = {}) {
        let result = this.toArray();

        // Filter by status
        if (options.status) {
            result = result.filter(p => p.status === options.status);
        }

        // Filter by framework
        if (options.framework) {
            result = result.filter(p => p.framework === options.framework);
        }

        // Filter by favorite
        if (options.favorite !== undefined) {
            result = result.filter(p => p.favorite === options.favorite);
        }

        // Search
        if (options.search) {
            const search = options.search.toLowerCase();
            result = result.filter(p =>
                p.name.toLowerCase().includes(search) ||
                p.framework?.toLowerCase().includes(search) ||
                p.path.toLowerCase().includes(search)
            );
        }

        // Sort
        const sortBy = options.sortBy || 'updatedAt';
        const sortOrder = options.sortOrder || 'desc';

        result.sort((a, b) => {
            const aVal = a[sortBy] || '';
            const bVal = b[sortBy] || '';
            const comparison = String(aVal).localeCompare(String(bVal));
            return sortOrder === 'desc' ? -comparison : comparison;
        });

        return result;
    }

    /**
     * Update a project
     * @param {string} id - Project ID
     * @param {Object} updates - Updates
     * @returns {Object|null} Updated project or null
     */
    async update(id, updates) {
        await this.init();

        const project = this.projects.get(id);
        if (!project) {
            return null;
        }

        // Apply updates
        Object.assign(project, updates, {
            updatedAt: Date.now()
        });

        await this.save();
        this.logger.info(`Updated project: ${project.name}`);
        return project;
    }

    /**
     * Delete a project
     * @param {string} id - Project ID
     * @returns {boolean} Success
     */
    async delete(id) {
        await this.init();

        const project = this.projects.get(id);
        if (!project) {
            return false;
        }

        this.projects.delete(id);
        await this.save();

        this.logger.info(`Deleted project: ${project.name}`);
        return true;
    }

    /**
     * Check if project exists
     * @param {string} id - Project ID
     * @returns {boolean}
     */
    has(id) {
        return this.projects.has(id);
    }

    /**
     * Check if path is already registered
     * @param {string} projectPath - Project path
     * @returns {Object|null} Existing project or null
     */
    findByPath(projectPath) {
        for (const project of this.projects.values()) {
            if (project.path === projectPath) {
                return project;
            }
        }
        return null;
    }

    /**
     * Toggle favorite status
     * @param {string} id - Project ID
     * @returns {Object|null} Updated project or null
     */
    async toggleFavorite(id) {
        const project = this.projects.get(id);
        if (!project) {
            return null;
        }

        project.favorite = !project.favorite;
        project.updatedAt = Date.now();
        await this.save();

        return project;
    }

    /**
     * Update project status
     * @param {string} id - Project ID
     * @param {string} status - New status
     * @param {Object} extra - Extra data (port, pid, etc.)
     */
    async updateStatus(id, status, extra = {}) {
        const project = this.projects.get(id);
        if (!project) {
            return null;
        }

        project.status = status;
        project.updatedAt = Date.now();

        if (extra.port !== undefined) {
            project.port = extra.port;
        }
        if (extra.pid !== undefined) {
            project.pid = extra.pid;
        }

        await this.save();
        return project;
    }

    /**
     * Get recent projects
     * @param {number} limit - Max count
     * @returns {Array} Recent projects
     */
    getRecent(limit = 5) {
        return this.getAll({ sortBy: 'updatedAt', sortOrder: 'desc' }).slice(0, limit);
    }

    /**
     * Get favorite projects
     * @returns {Array} Favorite projects
     */
    getFavorites() {
        return this.getAll({ favorite: true });
    }

    /**
     * Get running projects
     * @returns {Array} Running projects
     */
    getRunning() {
        return this.getAll({ status: 'running' });
    }

    /**
     * Convert Map to Array
     * @returns {Array} Projects array
     */
    toArray() {
        return Array.from(this.projects.values());
    }

    /**
     * Get statistics
     * @returns {Object} Stats
     */
    getStats() {
        const projects = this.toArray();
        return {
            total: projects.length,
            running: projects.filter(p => p.status === 'running').length,
            stopped: projects.filter(p => p.status === 'stopped').length,
            favorites: projects.filter(p => p.favorite).length,
            byFramework: this.getFrameworkStats()
        };
    }

    /**
     * Get framework statistics
     * @returns {Object} Framework counts
     */
    getFrameworkStats() {
        const stats = {};
        for (const project of this.projects.values()) {
            const fw = project.framework || 'Unknown';
            stats[fw] = (stats[fw] || 0) + 1;
        }
        return stats;
    }

    /**
     * Generate unique ID from name
     * @param {string} name - Project name
     * @returns {string} Slug ID
     */
    generateId(name) {
        const base = name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');

        let id = base;
        let counter = 1;

        while (this.projects.has(id)) {
            id = `${base}-${counter}`;
            counter++;
        }

        return id;
    }

    /**
     * Reset store (delete all)
     */
    async reset() {
        this.projects.clear();
        await this.save();
        this.logger.info('Store reset');
    }
}

module.exports = { ProjectStore };
