export interface Project {
  id: string;
  name: string;
  path: string;
  framework: string;
  packageManager: string;
  devCommand: string;
  previewCommand?: string;
  defaultPort: number;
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

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  language: string;
  autoStartProjects: boolean;
  portRange: { min: number; max: number };
  terminalShell: string;
  editor: 'auto' | 'vscode' | 'cursor' | 'windsurf' | 'sublime';
  showSystemTray: boolean;
  minimizeToTray: boolean;
  compactView: boolean;
  animations: boolean;
  notifications: boolean;
  telemetry: boolean;
}

export interface PackageScript {
  name: string;
  command: string;
}

export interface EnvVar {
  key: string;
  value: string;
}

export interface TerminalLog {
  id: string;
  projectId: string;
  type: 'stdout' | 'stderr' | 'exit' | 'system';
  data: string;
  timestamp: number;
}

export type LogEntry = TerminalLog;

export interface GitInfo {
  branch: string | null;
  clean: boolean;
  changes: number;
}

export interface PortInfo {
  port: number;
  inUse: boolean;
  process?: string;
}

export interface TerminalSize {
  cols: number;
  rows: number;
}