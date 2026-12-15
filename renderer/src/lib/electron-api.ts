export interface ElectronAPI {
  projects: {
    getAll: () => Promise<{ success: boolean; projects: any[] }>;
    add: (path: string) => Promise<{ success: boolean; project: any }>;
    remove: (id: string) => Promise<{ success: boolean }>;
    start: (id: string) => Promise<{ success: boolean }>;
    stop: (id: string) => Promise<{ success: boolean }>;
    restart: (id: string) => Promise<{ success: boolean }>;
    get: (id: string) => Promise<{ success: boolean; project: any }>;
    update: (id: string, updates: any) => Promise<{ success: boolean; project: any }>;
  };
  system: {
    selectFolder: () => Promise<{ success: boolean; path: string } | null>;
    openFolder: (path: string) => Promise<{ success: boolean }>;
    openEditor: (path: string, editor?: string) => Promise<{ success: boolean }>;
    openTerminal: (projectId: string) => Promise<{ success: boolean }>;
    checkPort: (port: number) => Promise<{ port: number; inUse: boolean }>;
    findPort: (min: number, max: number) => Promise<{ port: number }>;
    killPort: (port: number) => Promise<{ success: boolean }>;
  };
  settings: {
    get: () => Promise<any>;
    update: (settings: any) => Promise<any>;
  };
  git: {
    getBranch: (projectPath: string) => Promise<{ branch: string | null }>;
  };
  scripts: {
    getPackageScripts: (projectPath: string) => Promise<Record<string, string>>;
    run: (projectId: string, script: string) => Promise<{ success: boolean }>;
  };
  env: {
    read: (projectPath: string) => Promise<Record<string, string>>;
    write: (projectPath: string, env: Record<string, string>) => Promise<{ success: boolean }>;
  };
  onProjectsUpdate: (callback: (projects: any[]) => void) => () => void;
  onProjectLog: (callback: (projectId: string, log: any) => void) => () => void;
  onProjectStatus: (callback: (projectId: string, status: string) => void) => () => void;
}