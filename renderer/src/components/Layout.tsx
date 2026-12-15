'use client';

import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { ProjectView } from './ProjectView';
import { Terminal } from './Terminal';
import { SettingsModal } from './SettingsModal';
import { AddProjectModal } from './AddProjectModal';
import { useUIStore } from '@/lib/store';

export function Layout() {
  const { sidebarOpen, terminalOpen } = useUIStore();

  return (
    <div className="flex h-screen bg-bg-primary">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 flex overflow-hidden">
          <ProjectView />
        </main>
        {terminalOpen && <Terminal />}
      </div>
      <SettingsModal />
      <AddProjectModal />
    </div>
  );
}