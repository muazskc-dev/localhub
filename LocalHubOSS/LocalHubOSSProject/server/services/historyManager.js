/**
 * HistoryManager Service
 *
 * Handles persistent storage of projects and settings.
 * Data is stored in JSON files in the data/ directory.
 *
 * @version 1.0.0
 */

const fs = require('fs');
const path = require('path');

class HistoryManager {
    constructor(options = {}) {
        this.dataDir = options.dataDir || path.join(process.cwd(), 'data');

        this.projectsFile = path.join(this.dataDir, 'projects.json');
        this.settingsFile = path.join(this.dataDir, 'settings.json');

        this.logger = {
            info: (msg) => console.log(`[HistoryManager] ${msg}`),
            error: (msg, err) => console.error(`[HistoryManager] ERROR: ${msg}`, err || '')
        };

        this._ensureDataDir();
    }

    /**
     * Ensure data directory exists
     * @private
     */
    _ensureDataDir() {
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true });
            this.logger.info(`Created data directory: ${this.dataDir}`);
        }
    }

    /**
     * Load all data from disk
     * @returns {Object} { projects: [], settings: {} }
     */
    load() {
        try {
            const projects = this._loadJSON(this.projectsFile);
            const settings = this._loadJSON(this.settingsFile);

            return {
                projects: Array.isArray(projects) ? projects : [],
                settings: settings || {}
            };
        } catch (error) {
            this.logger.error('Failed to load history', error);
            return { projects: [], settings: {} };
        }
    }

    /**
     * Load a specific JSON file
     * @private
     * @param {string} filePath
     * @returns {any}
     */
    _loadJSON(filePath) {
        if (!fs.existsSync(filePath)) {
            return null;
        }
        const content = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(content);
    }

    /**
     * Save projects and settings to disk
     * @param {Object} data - { projects: [], settings: {} }
     */
    save(data) {
        try {
            const { projects = [], settings = {} } = data;

            // Save projects
            fs.writeFileSync(
                this.projectsFile,
                JSON.stringify(projects, null, 2),
                'utf8'
            );

            // Save settings
            fs.writeFileSync(
                this.settingsFile,
                JSON.stringify(settings, null, 2),
                'utf8'
            );

            this.logger.info(`Saved ${projects.length} projects and settings`);
            return true;
        } catch (error) {
            this.logger.error('Failed to save history', error);
            return false;
        }
    }

    /**
     * Save only projects
     * @param {Array} projects
     */
    saveProjects(projects) {
        try {
            fs.writeFileSync(
                this.projectsFile,
                JSON.stringify(projects, null, 2),
                'utf8'
            );
            this.logger.info(`Saved ${projects.length} projects`);
            return true;
        } catch (error) {
            this.logger.error('Failed to save projects', error);
            return false;
        }
    }

    /**
     * Save only settings
     * @param {Object} settings
     */
    saveSettings(settings) {
        try {
            fs.writeFileSync(
                this.settingsFile,
                JSON.stringify(settings, null, 2),
                'utf8'
            );
            this.logger.info('Saved settings');
            return true;
        } catch (error) {
            this.logger.error('Failed to save settings', error);
            return false;
        }
    }

    /**
     * Get data directory path
     * @returns {string}
     */
    getDataDir() {
        return this.dataDir;
    }

    /**
     * Clear all data
     */
    clear() {
        try {
            if (fs.existsSync(this.projectsFile)) {
                fs.unlinkSync(this.projectsFile);
            }
            if (fs.existsSync(this.settingsFile)) {
                fs.unlinkSync(this.settingsFile);
            }
            this.logger.info('Cleared all history data');
            return true;
        } catch (error) {
            this.logger.error('Failed to clear history', error);
            return false;
        }
    }
}

module.exports = { HistoryManager };
