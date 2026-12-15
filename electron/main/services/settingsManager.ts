import Store from 'electron-store';

export interface LocalHubSettings {
  theme: 'light' | 'dark' | 'system';
  autoStartProjects: boolean;
  portRange: { min: number; max: number };
  terminalShell: string;
  editor: 'auto' | 'vscode' | 'cursor' | 'windsurf' | 'sublime';
  showSystemTray: boolean;
  minimizeToTray: boolean;
  language: string;
  compactView: boolean;
  animations: boolean;
  notifications: boolean;
  telemetry: boolean;
}

const DEFAULT_SETTINGS: LocalHubSettings = {
  theme: 'system',
  autoStartProjects: false,
  portRange: { min: 3000, max: 9000 },
  terminalShell: process.platform === 'win32' ? 'powershell.exe' : 'bash',
  editor: 'auto',
  showSystemTray: true,
  minimizeToTray: false,
  language: 'en',
  compactView: false,
  animations: true,
  notifications: true,
  telemetry: false
};

export class SettingsManager {
  private store: Store<any>;
  private settingsCache: LocalHubSettings;

  constructor(store: Store<any>) {
    this.store = store;
    this.settingsCache = this.loadSettings();
  }

  private loadSettings(): LocalHubSettings {
    const saved = this.store.get('settings') as Partial<LocalHubSettings> | undefined;
    return { ...DEFAULT_SETTINGS, ...saved };
  }

  getSettings(): LocalHubSettings {
    return { ...this.settingsCache };
  }

  get<K extends keyof LocalHubSettings>(key: K): LocalHubSettings[K] {
    return this.settingsCache[key];
  }

  updateSettings(partial: Partial<LocalHubSettings>): LocalHubSettings {
    this.settingsCache = { ...this.settingsCache, ...partial };
    this.store.set('settings', this.settingsCache);
    return this.getSettings();
  }

  reset(): LocalHubSettings {
    this.settingsCache = { ...DEFAULT_SETTINGS };
    this.store.set('settings', this.settingsCache);
    return this.getSettings();
  }

  exportSettings(): string {
    return JSON.stringify(this.settingsCache, null, 2);
  }

  importSettings(json: string): boolean {
    try {
      const parsed = JSON.parse(json);
      this.settingsCache = { ...DEFAULT_SETTINGS, ...parsed };
      this.store.set('settings', this.settingsCache);
      return true;
    } catch {
      return false;
    }
  }
}

export const createSettingsManager = (store: Store<any>) => new SettingsManager(store);