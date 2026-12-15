"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSettingsManager = exports.SettingsManager = void 0;
const DEFAULT_SETTINGS = {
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
class SettingsManager {
    store;
    settingsCache;
    constructor(store) {
        this.store = store;
        this.settingsCache = this.loadSettings();
    }
    loadSettings() {
        const saved = this.store.get('settings');
        return { ...DEFAULT_SETTINGS, ...saved };
    }
    getSettings() {
        return { ...this.settingsCache };
    }
    get(key) {
        return this.settingsCache[key];
    }
    updateSettings(partial) {
        this.settingsCache = { ...this.settingsCache, ...partial };
        this.store.set('settings', this.settingsCache);
        return this.getSettings();
    }
    reset() {
        this.settingsCache = { ...DEFAULT_SETTINGS };
        this.store.set('settings', this.settingsCache);
        return this.getSettings();
    }
    exportSettings() {
        return JSON.stringify(this.settingsCache, null, 2);
    }
    importSettings(json) {
        try {
            const parsed = JSON.parse(json);
            this.settingsCache = { ...DEFAULT_SETTINGS, ...parsed };
            this.store.set('settings', this.settingsCache);
            return true;
        }
        catch {
            return false;
        }
    }
}
exports.SettingsManager = SettingsManager;
const createSettingsManager = (store) => new SettingsManager(store);
exports.createSettingsManager = createSettingsManager;
//# sourceMappingURL=settingsManager.js.map