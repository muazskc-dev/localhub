'use client';

import { useState } from 'react';
import { FolderPlus, Search, Settings, X, Star, Clock, Heart, Menu } from 'lucide-react';
import { useProjectStore, useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { Project } from '@/lib/types';

export function Sidebar() {
  const { sidebarOpen, setSidebarOpen, toggleSidebar } = useUIStore();
  const { projects, selectedProjectId, selectProject, addProject } = useProjectStore();
  const [filter, setFilter] = useState<'all' | 'running' | 'favorites' | 'recent'>('all');
  const [search, setSearch] = useState('');

  const handleNewProject = async () => {
    try {
      const result = await window.electronAPI?.system?.selectFolder();
      if (result?.path) {
        await window.electronAPI?.projects?.add(result.path);
      }
    } catch (error) {
      console.error('Failed to add project:', error);
    }
  };

  const filteredProjects = projects.filter((p: Project) => {
    if (filter === 'running' && p.status !== 'running') return false;
    if (filter === 'favorites' && !p.favorite) return false;
    if (filter === 'recent' && Date.now() - p.lastOpened > 7 * 24 * 60 * 60 * 1000) return false;
    if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const runningCount = projects.filter((p: Project) => p.status === 'running').length;

  return (
    <aside className={cn(
      'w-72 flex-shrink-0 flex flex-col border-r border-neutral-700 bg-neutral-800 transition-all duration-300',
      sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
    )}>
      <div className="flex h-16 items-center justify-between px-4 border-b border-neutral-700">
        <h1 className="flex items-center gap-2 text-xl font-bold text-white">
          <span className="w-8 h-8 rounded-lg bg-emerald-500 flex items-center justify-center text-neutral-900 font-mono text-sm">LH</span>
          LocalHub
        </h1>
        <button
          onClick={toggleSidebar}
          className="lg:hidden p-2 rounded hover:bg-neutral-700 text-neutral-400"
          aria-label="Toggle sidebar"
        >
          <X size={20} />
        </button>
      </div>

      <div className="p-3">
        <button
          onClick={handleNewProject}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 transition-colors text-sm font-medium"
        >
          <FolderPlus size={16} />
          New Project
        </button>
      </div>

      <div className="p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 size-4" />
          <input
            type="text"
            placeholder="Search projects..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-neutral-700/50 border border-neutral-600 text-white placeholder-neutral-500 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </div>
      </div>

      <nav className="flex-1 px-3 space-y-1">
        <button
          onClick={() => setFilter('all')}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
            filter === 'all'
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'
          )}
        >
          <span className="flex-1 text-left">All Projects</span>
          <span className="px-2 py-0.5 text-xs rounded-full bg-neutral-700 text-neutral-400">
            {projects.length}
          </span>
        </button>

        <button
          onClick={() => setFilter('running')}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
            filter === 'running'
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'
          )}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="flex-1 text-left">Running</span>
          <span className="px-2 py-0.5 text-xs rounded-full bg-emerald-500/10 text-emerald-400">
            {runningCount}
          </span>
        </button>

        <button
          onClick={() => setFilter('favorites')}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
            filter === 'favorites'
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'
          )}
        >
          <Star className="size-4" />
          <span className="flex-1 text-left">Favorites</span>
          <span className="px-2 py-0.5 text-xs rounded-full bg-neutral-700 text-neutral-400">
            {projects.filter((p: Project) => p.favorite).length}
          </span>
        </button>

        <button
          onClick={() => setFilter('recent')}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors',
            filter === 'recent'
              ? 'bg-emerald-500/10 text-emerald-400'
              : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'
          )}
        >
          <Clock size={16} />
          <span className="flex-1 text-left">Recent</span>
        </button>
      </nav>

      <div className="p-3 border-t border-neutral-700">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">Projects</h3>
        </div>
        <div className="max-h-[calc(100vh-300px)] overflow-y-auto space-y-1">
          {filteredProjects.length === 0 ? (
            <div className="text-center py-6 text-neutral-500 text-sm">
              {search ? 'No projects match your search' : 'No projects yet'}
            </div>
          ) : (
            filteredProjects.map((project: Project) => (
              <ProjectCard
                key={project.id}
                project={project}
                isSelected={selectedProjectId === project.id}
                onSelect={() => selectProject(project.id)}
              />
            ))
          )}
        </div>
      </div>

      <div className="p-3 border-t border-neutral-700">
        <button
          onClick={() => console.log('Settings clicked')}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-neutral-400 hover:bg-neutral-700 hover:text-white transition-colors"
        >
          <Settings size={18} />
          Settings
        </button>
      </div>
    </aside>
  );
}

function ProjectCard({ project, isSelected, onSelect }: { project: Project; isSelected: boolean; onSelect: () => void }) {
  const statusColors: Record<string, string> = {
    running: 'bg-emerald-500',
    starting: 'bg-yellow-500',
    stopped: 'bg-neutral-500',
    error: 'bg-red-500'
  };

  const frameworkColors: Record<string, string> = {
    nextjs: '#000000',
    react: '#61DAFB',
    vue: '#42B883',
    svelte: '#FF3E00',
    vite: '#646CFF',
    nuxt: '#00DC82',
    remix: '#EF2D5E',
    astro: '#FF5D01',
    flutter: '#02569B',
    expo: '#000020',
    node: '#339933',
    unknown: '#6B7280'
  };

  const frameworkIcons: Record<string, string> = {
    nextjs: '▲',
    react: '⚛',
    vue: 'V',
    svelte: 'S',
    vite: '⚡',
    nuxt: 'N',
    remix: 'R',
    astro: 'A',
    flutter: 'F',
    expo: 'E',
    node: 'N',
    unknown: '?'
  };

  return (
    <button
      onClick={onSelect}
      className={cn(
        'w-full flex items-center gap-3 p-2 rounded-lg text-left transition-all',
        isSelected
          ? 'bg-emerald-500/10 border border-emerald-500/50'
          : 'hover:bg-neutral-700'
      )}
    >
      <div
        className="w-8 h-8 rounded flex items-center justify-center text-xs font-bold text-white"
        style={{ backgroundColor: frameworkColors[project.framework] || frameworkColors.unknown }}
      >
        {frameworkIcons[project.framework] || '?'}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-white truncate">{project.name}</span>
          {project.favorite && <Heart className="size-3 text-red-400" fill="currentColor" />}
        </div>
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <span className="px-1.5 py-0.5 rounded text-xs font-mono bg-neutral-700">{project.framework}</span>
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: statusColors[project.status] }} />
          <span>{project.status}</span>
          {project.port && <span className="font-mono">:{project.port}</span>}
        </div>
      </div>
    </button>
  );
}
