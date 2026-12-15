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
  hasWebSupport?: boolean;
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

export class ProjectStore {
  private store: Store<{ projects: Project[] }>;

  constructor(store: Store<any>) {
    this.store = store as any;
    if (!this.store.has('projects')) {
      this.store.set('projects', []);
    }
  }

  getAll(): Project[] {
    return this.store.get('projects') || [];
  }

  get(id: string): Project | undefined {
    return this.getAll().find(p => p.id === id);
  }

  getByPath(path: string): Project | undefined {
    return this.getAll().find(p => p.path === path);
  }

  getRunning(): Project[] {
    return this.getAll().filter(p => p.status === 'running');
  }

  getFavorites(): Project[] {
    return this.getAll().filter(p => p.favorite);
  }

  add(input: ProjectCreateInput): Project {
    const projects = this.getAll();
    const now = Date.now();
    const project: Project = {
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

  update(id: string, updates: Partial<Project>): Project | null {
    const projects = this.getAll();
    const index = projects.findIndex(p => p.id === id);
    if (index === -1) return null;
    projects[index] = { ...projects[index], ...updates };
    this.store.set('projects', projects);
    return projects[index];
  }

  remove(id: string): boolean {
    const projects = this.getAll();
    const filtered = projects.filter(p => p.id !== id);
    if (filtered.length === projects.length) return false;
    this.store.set('projects', filtered);
    return true;
  }

  updateStatus(id: string, status: Project['status'], extra?: { pid?: number; port?: number }): Project | null {
    const updates: Partial<Project> = { status };
    if (extra?.pid) updates.pid = extra.pid;
    if (extra?.port) updates.port = extra.port;
    if (status === 'running') updates.lastOpened = Date.now();
    return this.update(id, updates);
  }

  setFavorite(id: string, favorite: boolean): Project | null {
    return this.update(id, { favorite });
  }

  setLastOpened(id: string): void {
    this.update(id, { lastOpened: Date.now() });
  }

  clearAll(): void {
    this.store.set('projects', []);
  }
}

export const createProjectStore = (store: Store<any>) => new ProjectStore(store);