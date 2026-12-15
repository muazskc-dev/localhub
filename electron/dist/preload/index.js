"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const electronAPI = {
    projects: {
        getAll: () => electron_1.ipcRenderer.invoke('get-projects'),
        add: (path) => electron_1.ipcRenderer.invoke('add-project', path),
        remove: (id) => electron_1.ipcRenderer.invoke('remove-project', id),
        start: (id) => electron_1.ipcRenderer.invoke('start-project', id),
        stop: (id) => electron_1.ipcRenderer.invoke('stop-project', id),
        restart: (id) => electron_1.ipcRenderer.invoke('restart-project', id),
        get: (id) => electron_1.ipcRenderer.invoke('get-project', id),
        update: (id, updates) => electron_1.ipcRenderer.invoke('update-project', id, updates)
    },
    system: {
        selectFolder: () => electron_1.ipcRenderer.invoke('select-folder'),
        openFolder: (path) => electron_1.ipcRenderer.invoke('open-folder', path),
        openEditor: (path, editor) => electron_1.ipcRenderer.invoke('open-editor', path, editor),
        openTerminal: (projectId) => electron_1.ipcRenderer.invoke('open-terminal', projectId),
        checkPort: (port) => electron_1.ipcRenderer.invoke('check-port', port),
        findPort: (min, max) => electron_1.ipcRenderer.invoke('find-port', min, max),
        killPort: (port) => electron_1.ipcRenderer.invoke('kill-port', port)
    },
    settings: {
        get: () => electron_1.ipcRenderer.invoke('get-settings'),
        update: (settings) => electron_1.ipcRenderer.invoke('update-settings', settings)
    },
    git: {
        getBranch: (projectPath) => electron_1.ipcRenderer.invoke('get-git-branch', projectPath)
    },
    scripts: {
        getPackageScripts: (projectPath) => electron_1.ipcRenderer.invoke('get-package-scripts', projectPath),
        run: (projectId, script) => electron_1.ipcRenderer.invoke('run-script', projectId, script)
    },
    env: {
        read: (projectPath) => electron_1.ipcRenderer.invoke('read-env', projectPath),
        write: (projectPath, env) => electron_1.ipcRenderer.invoke('write-env', projectPath, env)
    },
    onProjectsUpdate: (callback) => {
        const handler = (_event, projects) => callback(projects);
        electron_1.ipcRenderer.on('projects-update', handler);
        return () => electron_1.ipcRenderer.removeListener('projects-update', handler);
    },
    onProjectLog: (callback) => {
        const handler = (_event, projectId, log) => callback(projectId, log);
        electron_1.ipcRenderer.on('project-log', handler);
        return () => electron_1.ipcRenderer.removeListener('project-log', handler);
    },
    onProjectStatus: (callback) => {
        const handler = (_event, projectId, status) => callback(projectId, status);
        electron_1.ipcRenderer.on('project-status', handler);
        return () => electron_1.ipcRenderer.removeListener('project-status', handler);
    }
};
electron_1.contextBridge.exposeInMainWorld('electronAPI', electronAPI);
//# sourceMappingURL=index.js.map