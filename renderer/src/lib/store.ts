import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Project, Settings, LogEntry, TerminalSize } from '@/lib/types';

const browserStorage = typeof window !== 'undefined' ? window.localStorage : undefined;

const storage = {
  getItem: (name: string) => browserStorage?.getItem(name) ?? null,
  setItem: (name: string, value: string) => browserStorage?.setItem(name, value),
  removeItem: (name: string) => browserStorage?.removeItem(name),
};

interface ProjectState {
  projects: Project[];
  selectedProjectId: string | null;
  setProjects: (projects: Project[]) => void;
  addProject: (project: Project) => void;
  updateProject: (id: string, updates: Partial<Project>) => void;
  removeProject: (id: string) => void;
  selectProject: (id: string | null) => void;
  getSelectedProject: () => Project | undefined;
  getAll: () => Project[];
}

interface UISettings {
  sidebarOpen: boolean;
  terminalOpen: boolean;
  terminalSize: TerminalSize;
  previewMode: 'iframe' | 'external';
  theme: 'light' | 'dark' | 'system';
  setSidebarOpen: (open: boolean) => void;
  setTerminalOpen: (open: boolean) => void;
  setTerminalSize: (size: TerminalSize) => void;
  setPreviewMode: (mode: 'iframe' | 'external') => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  toggleSidebar: () => void;
  toggleTerminal: () => void;
}

interface LogState {
  logs: Record<string, LogEntry[]>;
  addLog: (log: LogEntry) => void;
  clearLogs: (projectId: string) => void;
  getLogs: (projectId: string) => LogEntry[];
}

interface SettingsState {
  settings: Settings;
  updateSettings: (settings: Partial<Settings>) => void;
}

export const useProjectStore = create<ProjectState>()(
  persist(
    (set, get) => ({
      projects: [],
      selectedProjectId: null,
      setProjects: (projects) => set({ projects }),
      addProject: (project) => set((state) => ({ projects: [project, ...state.projects] })),
      updateProject: (id, updates) => set((state) => ({
        projects: state.projects.map(p => p.id === id ? { ...p, ...updates } : p)
      })),
      removeProject: (id) => set((state) => ({
        projects: state.projects.filter(p => p.id !== id),
        selectedProjectId: state.selectedProjectId === id ? null : state.selectedProjectId
      })),
      selectProject: (id) => set({ selectedProjectId: id }),
      getSelectedProject: () => get().projects.find(p => p.id === get().selectedProjectId),
      getAll: () => get().projects,
    }),
    { name: 'localhub-projects', partialize: (state) => ({ projects: state.projects, selectedProjectId: state.selectedProjectId }), storage: createJSONStorage(() => storage) }
  )
);

export const useUIStore = create<UISettings>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      terminalOpen: false,
      terminalSize: { cols: 80, rows: 24 },
      previewMode: 'iframe',
      theme: 'system',
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setTerminalOpen: (open) => set({ terminalOpen: open }),
      setTerminalSize: (size) => set({ terminalSize: size }),
      setPreviewMode: (mode) => set({ previewMode: mode }),
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      toggleTerminal: () => set((state) => ({ terminalOpen: !state.terminalOpen }))
    }),
    { name: 'localhub-ui', storage: createJSONStorage(() => storage) }
  )
);

export const useLogStore = create<LogState>()(
  persist(
    (set, get) => ({
      logs: {},
      addLog: (log) => set((state) => {
        const projectLogs = state.logs[log.projectId] || [];
        const newLogs = {
          ...state.logs,
          [log.projectId]: [...projectLogs, log].slice(-5000)
        };
        return { logs: newLogs };
      }),
      clearLogs: (projectId) => set((state) => {
        const { [projectId]: _, ...rest } = state.logs;
        return { logs: rest };
      }),
      getLogs: (projectId) => get().logs[projectId] || []
    }),
    { name: 'localhub-logs', storage: createJSONStorage(() => storage) }
  )
);

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      settings: {
        theme: 'system',
        autoStartProjects: false,
        portRange: { min: 3000, max: 9000 },
        terminalShell: 'auto',
        editor: 'auto',
        showSystemTray: true,
        minimizeToTray: false,
        language: 'en',
        compactView: false,
        animations: true,
        notifications: true,
        telemetry: false
      },
      updateSettings: (updates) => set((state) => ({
        settings: { ...state.settings, ...updates }
      }))
    }),
    { name: 'localhub-settings', storage: createJSONStorage(() => storage) }
  )
);