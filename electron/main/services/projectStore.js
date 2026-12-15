"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProjectStore = exports.ProjectStore = void 0;
class ProjectStore {
    store;
    constructor(store) {
        this.store = store;
        if (!this.store.has('projects')) {
            this.store.set('projects', []);
        }
    }
    getAll() {
        return this.store.get('projects') || [];
    }
    get(id) {
        return this.getAll().find(p => p.id === id);
    }
    getByPath(path) {
        return this.getAll().find(p => p.path === path);
    }
    getRunning() {
        return this.getAll().filter(p => p.status === 'running');
    }
    getFavorites() {
        return this.getAll().filter(p => p.favorite);
    }
    add(input) {
        const projects = this.getAll();
        const now = Date.now();
        const project = {
            id: crypto.randomUUID(),
            name: input.name || input.path.split(/[\\/]/).pop() || 'Unknown',
            path: input.path,
            framework: input.framework || 'unknown',
            packageManager: input.packageManager || 'npm',
            devCommand: input.devCommand || 'npm run dev',
            previewCommand: input.previewCommand,
            defaultPort: input.defaultPort || 3000,
            port: null,
            status: 'stopped',
            lastOpened: now,
            favorite: false,
            hasWebSupport: true
        };
        projects.unshift(project);
        this.store.set('projects', projects);
        return project;
    }
    update(id, updates) {
        const projects = this.getAll();
        const index = projects.findIndex(p => p.id === id);
        if (index === -1)
            return null;
        projects[index] = { ...projects[index], ...updates };
        this.store.set('projects', projects);
        return projects[index];
    }
    remove(id) {
        const projects = this.getAll();
        const filtered = projects.filter(p => p.id !== id);
        if (filtered.length === projects.length)
            return false;
        this.store.set('projects', filtered);
        return true;
    }
    updateStatus(id, status, extra) {
        const updates = { status };
        if (extra?.pid)
            updates.pid = extra.pid;
        if (extra?.port)
            updates.port = extra.port;
        if (status === 'running')
            updates.lastOpened = Date.now();
        return this.update(id, updates);
    }
    setFavorite(id, favorite) {
        return this.update(id, { favorite });
    }
    setLastOpened(id) {
        this.update(id, { lastOpened: Date.now() });
    }
    clearAll() {
        this.store.set('projects', []);
    }
}
exports.ProjectStore = ProjectStore;
const createProjectStore = (store) => new ProjectStore(store);
exports.createProjectStore = createProjectStore;
//# sourceMappingURL=projectStore.js.map