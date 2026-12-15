'use client';

import { useState, useEffect } from 'react';
import { X, FolderOpen, Loader2, Check, ChevronDown, ChevronUp, Code, Globe, Smartphone, Zap, Terminal } from 'lucide-react';
import { useProjectStore, useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';

const FRAMEWORKS = [
  { id: 'auto', name: 'Auto-detect', icon: 'Zap' },
  { id: 'nextjs', name: 'Next.js', icon: 'Code' },
  { id: 'react', name: 'React (Vite)', icon: 'Code' },
  { id: 'vue', name: 'Vue', icon: 'Code' },
  { id: 'svelte', name: 'Svelte', icon: 'Code' },
  { id: 'nuxt', name: 'Nuxt', icon: 'Globe' },
  { id: 'astro', name: 'Astro', icon: 'Zap' },
  { id: 'flutter', name: 'Flutter Web', icon: 'Smartphone' },
  { id: 'expo', name: 'Expo Web', icon: 'Smartphone' },
  { id: 'node', name: 'Node.js', icon: 'Terminal' },
  { id: 'static', name: 'Static Site', icon: 'Globe' }
] as const;

const ICONS: Record<string, React.ReactNode> = {
  Zap: <Zap size={16} />,
  Code: <Code size={16} />,
  Globe: <Globe size={16} />,
  Smartphone: <Smartphone size={16} />,
  Terminal: <Terminal size={16} />
};

export function AddProjectModal() {
  const { addProject, getAll: getProjects } = useProjectStore();
  const [isOpen, setIsOpen] = useState(false);
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [framework, setFramework] = useState<'auto' | string>('auto');
  const [detecting, setDetecting] = useState(false);
  const [detection, setDetection] = useState<{ framework: string; confidence: number } | null>(null);
  const [showFrameworks, setShowFrameworks] = useState(false);

  const handleSelectFolder = async () => {
    try {
      const result = await window.electronAPI?.system?.selectFolder();
      if (result?.path) {
        setPath(result.path);
        const folderName = result.path.split(/[\\/]/).pop() || '';
        setName(folderName);
        await detectFramework(result.path);
      }
    } catch (error) {
      console.error('Failed to select folder:', error);
    }
  };

  const detectFramework = async (projectPath: string) => {
    setDetecting(true);
    try {
      const scripts = await window.electronAPI?.scripts?.getPackageScripts(projectPath);
      if (scripts) {
        const detected = analyzeFramework(scripts, projectPath);
        setDetection(detected);
        if (detected.framework !== 'auto') {
          setFramework(detected.framework);
        }
      }
    } catch (error) {
      console.error('Detection failed:', error);
    } finally {
      setDetecting(false);
    }
  };

  const analyzeFramework = (scripts: Record<string, string>, projectPath: string): { framework: string; confidence: number } => {
    const scriptKeys = Object.keys(scripts).join(' ').toLowerCase();
    
    if (scriptKeys.includes('next dev') || scriptKeys.includes('next build')) return { framework: 'nextjs', confidence: 95 };
    if (scriptKeys.includes('vite') || (scriptKeys.includes('dev') && scriptKeys.includes('preview'))) return { framework: 'react', confidence: 80 };
    if (scriptKeys.includes('vue-cli-service') || scriptKeys.includes('vue dev')) return { framework: 'vue', confidence: 90 };
    if (scriptKeys.includes('svelte-kit') || scriptKeys.includes('svelte dev')) return { framework: 'svelte', confidence: 90 };
    if (scriptKeys.includes('nuxt')) return { framework: 'nuxt', confidence: 95 };
    if (scriptKeys.includes('astro')) return { framework: 'astro', confidence: 95 };
    if (scriptKeys.includes('flutter')) return { framework: 'flutter', confidence: 90 };
    if (scriptKeys.includes('expo') || scriptKeys.includes('expo start')) return { framework: 'expo', confidence: 95 };
    if (scriptKeys.includes('nodemon') || scriptKeys.includes('ts-node')) return { framework: 'node', confidence: 85 };
    
    return { framework: 'auto', confidence: 50 };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!path.trim()) return;

    const projects = getProjects();
    const existing = projects.find(p => p.path === path);
    if (existing) {
      alert('This folder is already added as a project');
      return;
    }

    try {
      await window.electronAPI?.projects?.add(path);
      setIsOpen(false);
      setPath('');
      setName('');
      setFramework('auto');
      setDetection(null);
    } catch (error) {
      console.error('Failed to add project:', error);
      alert('Failed to add project');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center animate-fade-in">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setIsOpen(false)} />
      <div className="relative w-full max-w-2xl max-h-[90vh] bg-bg-secondary border border-border-primary rounded-2xl overflow-hidden flex flex-col animate-scale-in">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-primary">
          <h2 className="text-lg font-semibold text-text-primary">New Project</h2>
          <button onClick={() => setIsOpen(false)} className="p-2 rounded hover:bg-bg-hover text-text-muted">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-text-primary mb-2">Project Folder</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={path}
                onChange={e => setPath(e.target.value)}
                placeholder="Select a folder containing your project"
                className="flex-1 px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary placeholder-text-muted focus:border-accent-primary focus:outline-none"
                readOnly
              />
              <button
                type="button"
                onClick={handleSelectFolder}
                className="px-4 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-secondary hover:bg-bg-hover hover:text-text-primary flex items-center gap-2"
              >
                <FolderOpen size={16} />
                Browse
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-2">Project Name</label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Auto-detected from folder name"
              className="w-full px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary placeholder-text-muted focus:border-accent-primary focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-2">Framework</label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowFrameworks(!showFrameworks)}
                className="w-full px-3 py-2 rounded-lg bg-bg-tertiary border border-border-primary text-text-primary flex items-center justify-between focus:border-accent-primary focus:outline-none"
              >
                <span className="flex items-center gap-2">
                  {detecting && <Loader2 size={16} className="animate-spin text-accent-primary" />}
                  {ICONS[FRAMEWORKS.find(f => f.id === framework)?.icon || 'Zap']}
                  <span>{FRAMEWORKS.find(f => f.id === framework)?.name || 'Auto-detect'}</span>
                  {detection && <span className="px-2 py-0.5 text-xs rounded bg-accent-bg text-accent-primary">Detected: {detection.confidence}%</span>}
                </span>
                {showFrameworks ? <ChevronUp size={16} className="text-text-muted" /> : <ChevronDown size={16} className="text-text-muted" />}
              </button>

              {showFrameworks && (
                <div className="absolute z-10 w-full mt-1 bg-bg-secondary border border-border-primary rounded-lg shadow-lg max-h-60 overflow-y-auto animate-fade-in">
                  {FRAMEWORKS.map(fw => (
                    <button
                      key={fw.id}
                      type="button"
                      onClick={() => { setFramework(fw.id); setShowFrameworks(false); }}
                      className={cn(
                        'w-full px-3 py-2 flex items-center gap-3 text-left transition-colors',
                        framework === fw.id
                          ? 'bg-accent-bg text-accent-primary'
                          : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                      )}
                    >
                      {ICONS[fw.icon]}
                      <span>{fw.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {detection && (
            <div className="p-3 rounded-lg bg-accent-bg border border-accent-primary/30">
              <div className="flex items-center gap-2 text-sm text-accent-primary">
                <Check size={16} />
                <span>Auto-detected <strong>{FRAMEWORKS.find(f => f.id === detection?.framework)?.name || detection?.framework}</strong> with {detection?.confidence}% confidence</span>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-border-primary flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-4 py-2 rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!path.trim()}
              className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary font-medium hover:bg-accent-secondary disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Add Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}