import { contextBridge, ipcRenderer } from 'electron';

// Type definitions for the exposed API
export interface ElectronAPI {
  projects: {
    getAll: () => Promise<any[]>;
    add: (path: string) => Promise<any>;
    remove: (id: string) => Promise<void>;
    start: (id: string) => Promise<void>;
    stop: (id: string) => Promise<void>;
    restart: (id: string) => Promise<void>;
    get: (id: string) => Promise<any>;
    update: (id: string, updates: Record<string, any>) => Promise<void>;
  };
  system: {
    selectFolder: () => Promise<{ path: string } | null>;
    openFolder: (path: string) => Promise<void>;
    openEditor: (path: string, editor?: string) => Promise<void>;
    openTerminal: (projectId: string) => Promise<void>;
    checkPort: (port: number) => Promise<boolean>;
    findPort: (min: number, max: number) => Promise<number>;
    killPort: (port: number) => Promise<boolean>;
  };
  settings: {
    get: () => Promise<any>;
    update: (settings: Record<string, any>) => Promise<void>;
  };
  git: {
    getBranch: (projectPath: string) => Promise<string | null>;
  };
  scripts: {
    getPackageScripts: (projectPath: string) => Promise<Record<string, string>>;
    run: (projectId: string, script: string) => Promise<void>;
  };
  env: {
    read: (projectPath: string) => Promise<Record<string, string>>;
    write: (projectPath: string, env: Record<string, string>) => Promise<void>;
  };
  onProjectsUpdate: (callback: (projects: any[]) => void) => () => void;
  onProjectLog: (callback: (projectId: string, log: any) => void) => () => void;
  onProjectStatus: (callback: (projectId: string, status: string) => void) => () => void;
}

const electronAPI: ElectronAPI = {
  projects: {
    getAll: () => ipcRenderer.invoke('get-projects'),
    add: (path: string) => ipcRenderer.invoke('add-project', path),
    remove: (id: string) => ipcRenderer.invoke('remove-project', id),
    start: (id: string) => ipcRenderer.invoke('start-project', id),
    stop: (id: string) => ipcRenderer.invoke('stop-project', id),
    restart: (id: string) => ipcRenderer.invoke('restart-project', id),
    get: (id: string) => ipcRenderer.invoke('get-project', id),
    update: (id: string, updates: Record<string, any>) => ipcRenderer.invoke('update-project', id, updates)
  },

  system: {
    selectFolder: () => ipcRenderer.invoke('select-folder'),
    openFolder: (path: string) => ipcRenderer.invoke('open-folder', path),
    openEditor: (path: string, editor?: string) => ipcRenderer.invoke('open-editor', path, editor),
    openTerminal: (projectId: string) => ipcRenderer.invoke('open-terminal', projectId),
    checkPort: (port: number) => ipcRenderer.invoke('check-port', port),
    findPort: (min: number, max: number) => ipcRenderer.invoke('find-port', min, max),
    killPort: (port: number) => ipcRenderer.invoke('kill-port', port)
  },

  settings: {
    get: () => ipcRenderer.invoke('get-settings'),
    update: (settings: Record<string, any>) => ipcRenderer.invoke('update-settings', settings)
  },

  git: {
    getBranch: (projectPath: string) => ipcRenderer.invoke('get-git-branch', projectPath)
  },

  scripts: {
    getPackageScripts: (projectPath: string) => ipcRenderer.invoke('get-package-scripts', projectPath),
    run: (projectId: string, script: string) => ipcRenderer.invoke('run-script', projectId, script)
  },

  env: {
    read: (projectPath: string) => ipcRenderer.invoke('read-env', projectPath),
    write: (projectPath: string, env: Record<string, string>) => ipcRenderer.invoke('write-env', projectPath, env)
  },

  onProjectsUpdate: (callback: (projects: any[]) => void) => {
    const handler = (_event: any, projects: any[]) => callback(projects);
    ipcRenderer.on('projects-update', handler);
    return () => ipcRenderer.removeListener('projects-update', handler);
  },

  onProjectLog: (callback: (projectId: string, log: any) => void) => {
    const handler = (_event: any, projectId: string, log: any) => callback(projectId, log);
    ipcRenderer.on('project-log', handler);
    return () => ipcRenderer.removeListener('project-log', handler);
  },

  onProjectStatus: (callback: (projectId: string, status: string) => void) => {
    const handler = (_event: any, projectId: string, status: string) => callback(projectId, status);
    ipcRenderer.on('project-status', handler);
    return () => ipcRenderer.removeListener('project-status', handler);
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

// Type declaration for global window object
declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
