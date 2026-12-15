import { Store } from 'electron-store';
export interface LocalHubSettings {
    theme: 'light' | 'dark' | 'system';
    autoStartProjects: boolean;
    portRange: {
        min: number;
        max: number;
    };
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
export declare class SettingsManager {
    private store;
    private settingsCache;
    constructor(store: Store<any>);
    private loadSettings;
    getSettings(): LocalHubSettings;
    get<K extends keyof LocalHubSettings>(key: K): LocalHubSettings[K];
    updateSettings(partial: Partial<LocalHubSettings>): LocalHubSettings;
    reset(): LocalHubSettings;
    exportSettings(): string;
    importSettings(json: string): boolean;
}
export declare const createSettingsManager: (store: Store<any>) => SettingsManager;
//# sourceMappingURL=settingsManager.d.ts.map