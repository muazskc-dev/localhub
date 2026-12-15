'use client';

import { useState } from 'react';
import { Menu, Sun, Moon, Monitor, Bell, ChevronDown, MoreVertical, Search, Settings, Heart } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export function Header() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const { sidebarOpen, terminalOpen, toggleSidebar, toggleTerminal, setTerminalOpen } = useUIStore();
  const [showProfile, setShowProfile] = useState(false);

  return (
    <header className="h-16 flex items-center justify-between px-4 border-b border-border-primary bg-bg-secondary">
      <div className="flex items-center gap-4">
        <button
          onClick={toggleSidebar}
          className="lg:hidden p-2 rounded-lg hover:bg-bg-hover text-text-secondary"
          aria-label="Toggle sidebar"
        >
          <Menu size={22} />
        </button>

        <div className="relative hidden sm:block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted size-4" />
          <input
            type="text"
            placeholder="Search projects (Cmd+K)..."
            className="w-64 pl-9 pr-9 py-1.5 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary placeholder-text-muted text-sm focus:border-accent-primary focus:outline-none"
            onKeyDown={e => { if (e.metaKey && e.key === 'k') e.preventDefault(); }}
          />
          <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-text-muted px-1.5 py-0.5 bg-bg-tertiary rounded">⌘K</kbd>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="p-2 rounded-lg hover:bg-bg-hover text-text-secondary"
          aria-label="Toggle theme"
        >
          {resolvedTheme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
        </button>

        <button
          onClick={toggleTerminal}
          className={cn(
            'p-2 rounded-lg text-text-secondary transition-colors',
            terminalOpen ? 'bg-accent-bg text-accent-primary' : 'hover:bg-bg-hover'
          )}
          aria-label="Toggle terminal"
        >
          <Monitor size={20} />
        </button>

        <button
          className="p-2 rounded-lg hover:bg-bg-hover text-text-secondary relative"
          aria-label="Notifications"
        >
          <Bell size={20} />
          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-danger-primary" />
        </button>

        <div className="relative">
          <button
            onClick={() => setShowProfile(!showProfile)}
            className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-bg-hover"
          >
            <div className="w-8 h-8 rounded-full bg-accent-primary flex items-center justify-center text-bg-primary font-medium text-sm">
              LH
            </div>
            <span className="hidden md:block text-sm font-medium text-text-primary">Developer</span>
            <ChevronDown className="size-4 text-text-muted" />
          </button>

          {showProfile && (
            <div className="absolute right-0 mt-2 w-48 bg-bg-secondary border border-border-primary rounded-lg shadow-lg py-1 z-50">
              <div className="px-3 py-2 border-b border-border-primary">
                <p className="text-sm font-medium text-text-primary">LocalHub</p>
                <p className="text-xs text-text-muted">v0.1.0-dev</p>
              </div>
              <button className="w-full flex items-center gap-2 px-3 py-2 text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary">
                <Settings size={16} /> Settings
              </button>
              <button className="w-full flex items-center gap-2 px-3 py-2 text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary">
                <MoreVertical size={16} /> About
              </button>
              <hr className="my-1 border-border-primary" />
              <button className="w-full flex items-center gap-2 px-3 py-2 text-sm text-danger-primary hover:bg-bg-hover">
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}