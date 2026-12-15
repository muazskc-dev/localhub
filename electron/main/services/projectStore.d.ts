import Store from 'electron-store';
export interface Project {
    id: string;
    name: string;
    path: string;
    framework: string;
    packageManager?: string;
    devCommand?: string;
    previewCommand?: string;
    defaultPort?: number;
    port: number | null;
    status: 'stopped' | 'starting' | 'running' | 'error';
    pid?: number;
    gitBranch?: string;
    lastOpened: number;
    favorite: boolean;
    hasWebSupport: boolean;
}
export interface ProjectCreateInput {
    path: string;
    name?: string;
    framework?: string;
    packageManager?: string;
    devCommand?: string;
    previewCommand?: string;
    defaultPort?: number;
}
export declare class ProjectStore {
    private store;
    constructor(store: Store<{
        settings: any;
        projects: Project[];
    }>);
    getAll(): Project[];
    get(id: string): Project | undefined;
    getByPath(path: string): Project | undefined;
    getRunning(): Project[];
    getFavorites(): Project[];
    add(input: ProjectCreateInput): Project;
    update(id: string, updates: Partial<Project>): Project | null;
    remove(id: string): boolean;
    updateStatus(id: string, status: Project['status'], extra?: {
        pid?: number;
        port?: number;
    }): Project | null;
    setFavorite(id: string, favorite: boolean): Project | null;
    setLastOpened(id: string): void;
    clearAll(): void;
}
export declare const createProjectStore: (store: Store<any>) => ProjectStore;
//# sourceMappingURL=projectStore.d.ts.map