'use client';

import { useState, useEffect } from 'react';
import { X, Save, RotateCcw, FolderOpen, Monitor, Code, Terminal, Palette, Globe, Bell, Database, Shield, Key, GitBranch, Zap, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { useSettingsStore, useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Settings } from '@/lib/types';

const TABS = [
  { id: 'general', label: 'General', icon: Sparkles },
  { id: 'terminal', label: 'Terminal', icon: Terminal },
  { id: 'editor', label: 'Editor', icon: Code },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'advanced', label: 'Advanced', icon: Zap }
] as const;

export function SettingsModal() {
  const { settings, updateSettings } = useSettingsStore();
  const { setSidebarOpen } = useUIStore();
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]['id']>('general');
  const [isOpen, setIsOpen] = useState(false);
  const [localSettings, setLocalSettings] = useState(settings);

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  const handleSave = () => {
    updateSettings(localSettings);
    setIsOpen(false);
  };

  const handleReset = () => {
    if (confirm('Reset all settings to defaults?')) {
      updateSettings({});
      const defaults: Settings = {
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
      };
      setLocalSettings(defaults);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(localSettings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'localhub-settings.json';
    a.click();
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const imported = JSON.parse(event.target?.result as string);
          setLocalSettings(imported);
        } catch {
          alert('Invalid settings file');
        }
      };
      reader.readAsText(file);
    }
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary"
      >
        <Sparkles size={16} />
        Settings
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center animate-fade-in">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setIsOpen(false)} />
          <div className="relative w-full max-w-3xl max-h-[90vh] bg-bg-secondary border border-border-primary rounded-2xl overflow-hidden flex flex-col animate-scale-in">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border-primary">
              <h2 className="text-lg font-semibold text-text-primary">Settings</h2>
              <button onClick={() => setIsOpen(false)} className="p-2 rounded hover:bg-bg-hover text-text-muted">
                <X size={20} />
              </button>
            </div>

            <div className="flex flex-1 overflow-hidden">
              <nav className="w-48 border-r border-border-primary p-3 flex flex-col gap-1 overflow-y-auto">
                {TABS.map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left',
                      activeTab === tab.id
                        ? 'bg-accent-bg text-accent-primary'
                        : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                    )}
                  >
                    <tab.icon size={18} />
                    {tab.label}
                  </button>
                ))}
              </nav>

              <div className="flex-1 p-6 overflow-y-auto">
                {activeTab === 'general' && <GeneralSettings settings={localSettings} onChange={setLocalSettings} />}
                {activeTab === 'terminal' && <TerminalSettings settings={localSettings} onChange={setLocalSettings} />}
                {activeTab === 'editor' && <EditorSettings settings={localSettings} onChange={setLocalSettings} />}
                {activeTab === 'appearance' && <AppearanceSettings settings={localSettings} onChange={setLocalSettings} />}
                {activeTab === 'advanced' && <AdvancedSettings settings={localSettings} onChange={setLocalSettings} onReset={handleReset} onExport={handleExport} onImport={handleImport} />}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border-primary">
              <button onClick={() => setIsOpen(false)} className="px-4 py-2 rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary">
                Cancel
              </button>
              <button onClick={handleSave} className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary font-medium hover:bg-accent-secondary">
                <Save size={16} className="inline mr-1" /> Save Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <label className="block text-sm font-medium text-text-primary mb-1">{label}</label>
      {description && <p className="text-xs text-text-muted mb-2">{description}</p>}
      <div>{children}</div>
    </div>
  );
}

function GeneralSettings({ settings, onChange }: { settings: any; onChange: (s: any) => void }) {
  return (
    <div className="space-y-6 max-w-xl">
      <SettingRow
        label="Language"
        description="Interface language"
      >
        <select
          value={settings.language}
          onChange={e => onChange({ ...settings, language: e.target.value })}
          className="w-full max-w-xs px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
        >
          <option value="en">English</option>
          <option value="tr">Türkçe</option>
          <option value="de">Deutsch</option>
          <option value="fr">Français</option>
          <option value="es">Español</option>
          <option value="ja">日本語</option>
          <option value="zh">中文</option>
          <option value="ko">한국어</option>
          <option value="ru">Русский</option>
          <option value="pt">Português</option>
          <option value="ar">العربية</option>
          <option value="hi">हिन्दी</option>
        </select>
      </SettingRow>

      <SettingRow
        label="Auto-start Projects"
        description="Automatically start projects on app launch"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoStartProjects}
            onChange={e => onChange({ ...settings, autoStartProjects: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <SettingRow
        label="Port Range"
        description="Port range for automatic allocation"
      >
        <div className="flex items-center gap-3 max-w-md">
          <input
            type="number"
            value={settings.portRange.min}
            onChange={e => onChange({ ...settings, portRange: { ...settings.portRange, min: parseInt(e.target.value) } })}
            className="w-24 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
            min="1024" max="65535"
          />
          <span className="text-text-muted">–</span>
          <input
            type="number"
            value={settings.portRange.max}
            onChange={e => onChange({ ...settings, portRange: { ...settings.portRange, max: parseInt(e.target.value) } })}
            className="w-24 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
            min="1024" max="65535"
          />
        </div>
      </SettingRow>

      <SettingRow
        label="Focus Mode"
        description="Only one project runs at a time"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.focusMode}
            onChange={e => onChange({ ...settings, focusMode: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <SettingRow
        label="Auto-stop on Switch"
        description="Stop current project when starting another"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoStopOnSwitch}
            onChange={e => onChange({ ...settings, autoStopOnSwitch: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>
    </div>
  );
}

function TerminalSettings({ settings, onChange }: { settings: any; onChange: (s: any) => void }) {
  return (
    <div className="space-y-6 max-w-xl">
      <SettingRow
        label="Default Shell"
        description="Terminal shell to use"
      >
        <select
          value={settings.terminalShell}
          onChange={e => onChange({ ...settings, terminalShell: e.target.value })}
          className="w-full max-w-xs px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
        >
          <option value="auto">Auto-detect</option>
          <option value="powershell.exe">PowerShell</option>
          <option value="cmd.exe">Command Prompt</option>
          <option value="pwsh">PowerShell 7+</option>
          <option value="bash">Bash</option>
          <option value="zsh">Zsh</option>
          <option value="fish">Fish</option>
        </select>
      </SettingRow>

      <SettingRow
        label="Font Size"
        description="Terminal font size in pixels"
      >
        <input
          type="number"
          value={13}
          onChange={e => onChange({ ...settings, terminalFontSize: parseInt(e.target.value) })}
          className="w-24 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
          min="10" max="24"
        />
      </SettingRow>

      <SettingRow
        label="Cursor Blink"
        description="Enable blinking cursor"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={true}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <SettingRow
        label="Scrollback Lines"
        description="Number of lines to keep in scrollback buffer"
      >
        <input
          type="number"
          value={5000}
          onChange={e => onChange({ ...settings, terminalScrollback: parseInt(e.target.value) })}
          className="w-24 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
          min="1000" max="50000"
        />
      </SettingRow>
    </div>
  );
}

function EditorSettings({ settings, onChange }: { settings: any; onChange: (s: any) => void }) {
  return (
    <div className="space-y-6 max-w-xl">
      <SettingRow
        label="Default Editor"
        description="Editor to use when opening projects"
      >
        <select
          value={settings.editor}
          onChange={e => onChange({ ...settings, editor: e.target.value as any })}
          className="w-full max-w-xs px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary focus:border-accent-primary focus:outline-none"
        >
          <option value="auto">Auto-detect</option>
          <option value="vscode">VS Code</option>
          <option value="cursor">Cursor</option>
          <option value="windsurf">Windsurf</option>
          <option value="sublime">Sublime Text</option>
        </select>
      </SettingRow>

      <SettingRow
        label="Open in Editor on Start"
        description="Automatically open project in editor when starting"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={false}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>
    </div>
  );
}

function AppearanceSettings({ settings, onChange }: { settings: any; onChange: (s: any) => void }) {
  return (
    <div className="space-y-6 max-w-xl">
      <SettingRow
        label="Theme"
        description="Color theme for the application"
      >
        <div className="flex gap-3">
          {['light', 'dark', 'system'].map(theme => (
            <button
              key={theme}
              onClick={() => onChange({ ...settings, theme: theme as any })}
              className={`flex-1 flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                settings.theme === theme
                  ? 'border-accent-primary bg-accent-bg'
                  : 'border-border-primary bg-bg-tertiary hover:border-accent-primary/50'
              }`}
            >
              <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${
                theme === 'light' ? 'bg-white border border-gray-200' :
                theme === 'dark' ? 'bg-gray-900' :
                'bg-gradient-to-br from-white to-gray-900'
              }`}>
                {theme === 'light' && <span className="text-2xl">☀️</span>}
                {theme === 'dark' && <span className="text-2xl">🌙</span>}
                {theme === 'system' && <span className="text-2xl">💻</span>}
              </div>
              <span className="text-sm font-medium capitalize">{theme}</span>
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        label="Compact View"
        description="Reduce spacing for more content"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.compactView}
            onChange={e => onChange({ ...settings, compactView: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <SettingRow
        label="Animations"
        description="Enable UI transitions and animations"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.animations}
            onChange={e => onChange({ ...settings, animations: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <SettingRow
        label="Notifications"
        description="Show system notifications"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.notifications}
            onChange={e => onChange({ ...settings, notifications: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>
    </div>
  );
}

function AdvancedSettings({ settings, onChange, onReset, onExport, onImport }: { settings: any; onChange: (s: any) => void; onReset: () => void; onExport: () => void; onImport: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <div className="space-y-6 max-w-xl">
      <SettingRow
        label="Data Directory"
        description="Where LocalHub stores its data"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={settings.dataDirectory || 'Default (AppData/LocalHub)'}
            readOnly
            className="flex-1 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-muted"
          />
          <button className="px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-secondary hover:bg-bg-hover hover:text-text-primary">
            <FolderOpen size={16} />
          </button>
        </div>
      </SettingRow>

      <SettingRow
        label="Telemetry"
        description="Send anonymous usage data to improve LocalHub"
      >
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.telemetry}
            onChange={e => onChange({ ...settings, telemetry: e.target.checked })}
            className="w-4 h-4 rounded border-border-primary bg-bg-tertiary text-accent-primary focus:ring-accent-primary"
          />
          <span className="text-text-secondary">Enable</span>
        </label>
      </SettingRow>

      <div className="pt-4 border-t border-border-primary">
        <h4 className="font-medium text-text-primary mb-4">Danger Zone</h4>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={onExport}
            className="px-4 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-secondary hover:bg-bg-hover hover:text-text-primary"
          >
            Export Settings
          </button>
          <label className="px-4 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-secondary hover:bg-bg-hover hover:text-text-primary cursor-pointer">
            Import Settings
            <input type="file" accept=".json" onChange={onImport} className="hidden" />
          </label>
          <button
            onClick={onReset}
            className="px-4 py-2 rounded-lg bg-danger-bg border border-danger-primary text-danger-primary hover:bg-danger-primary/20"
          >
            Reset to Defaults
          </button>
        </div>
      </div>
    </div>
  );
}