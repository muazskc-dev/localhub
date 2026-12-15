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
        selectFolder: () => Promise<{
            path: string;
        } | null>;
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
declare global {
    interface Window {
        electronAPI: ElectronAPI;
    }
}
//# sourceMappingURL=index.d.ts.map