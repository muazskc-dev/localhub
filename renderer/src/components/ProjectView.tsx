'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Terminal, MoreVertical, Copy, X, AlertCircle, Loader2, Play, Pause, Trash2, Star, FolderOpen, RefreshCw } from 'lucide-react';
import { useProjectStore, useLogStore, useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { Project, LogEntry } from '@/lib/types';

const FRAMEWORK_INFO: Record<string, { label: string; color: string; icon: string }> = {
  nextjs: { label: 'Next.js', color: '#000000', icon: '▲' },
  react: { label: 'React', color: '#61DAFB', icon: '⚛' },
  vue: { label: 'Vue', color: '#42B883', icon: 'V' },
  svelte: { label: 'Svelte', color: '#FF3E00', icon: 'S' },
  vite: { label: 'Vite', color: '#646CFF', icon: '⚡' },
  nuxt: { label: 'Nuxt', color: '#00DC82', icon: 'N' },
  remix: { label: 'Remix', color: '#EF2D5E', icon: 'R' },
  astro: { label: 'Astro', color: '#FF5D01', icon: 'A' },
  flutter: { label: 'Flutter', color: '#02569B', icon: 'F' },
  expo: { label: 'Expo', color: '#000020', icon: 'E' },
  node: { label: 'Node.js', color: '#339933', icon: 'N' },
  static: { label: 'Static', color: '#6B7280', icon: '📄' },
  unknown: { label: 'Unknown', color: '#6B7280', icon: '?' }
};

export function ProjectView() {
  const { projects, selectedProjectId, selectProject, updateProject, removeProject: removeProjectFromStore } = useProjectStore();
  const { addLog, getLogs, clearLogs } = useLogStore();
  const { setPreviewMode, previewMode, setTerminalOpen, terminalOpen } = useUIStore();

  const selectedProject = projects.find((p: Project) => p.id === selectedProjectId);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeError, setIframeError] = useState(false);
  const [showMenu, setShowMenu] = useState<string | null>(null);
  const logs = selectedProject ? getLogs(selectedProject.id) : [];

  // Connect to WebSocket for real-time logs
  useEffect(() => {
    if (!selectedProjectId || terminalOpen) return;

    const ws = new WebSocket('ws://localhost:3001/ws');

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'subscribe', projectId: selectedProjectId }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'log' && msg.projectId === selectedProjectId) {
          addLog({
            id: `${Date.now()}-${Math.random()}`,
            projectId: msg.projectId,
            type: msg.logType || 'stdout',
            data: msg.data,
            timestamp: msg.timestamp || Date.now()
          });
        }
        if (msg.type === 'projects_update') {
          // Update projects from server
          console.log('Projects updated:', msg.projects);
        }
      } catch {}
    };

    ws.onclose = () => {
      // Reconnect after 3 seconds
      if (terminalOpen) {
        setTimeout(() => {}, 3000);
      }
    };

    return () => {
      ws.close();
    };
  }, [selectedProjectId, terminalOpen]);

  useEffect(() => {
    if (selectedProject?.port && selectedProject.status === 'running') {
      const url = `http://localhost:${selectedProject.port}`;
      if (iframeRef.current) {
        setIframeLoaded(false);
        setIframeError(false);
        iframeRef.current.src = url;
      }
    }
  }, [selectedProject?.port, selectedProject?.status]);

  const handleIframeLoad = () => {
    setIframeLoaded(true);
    setIframeError(false);
  };

  const handleIframeError = () => {
    setIframeError(true);
    setIframeLoaded(false);
  };

  const handleStart = async () => {
    if (!selectedProject) return;
    try {
      await window.electronAPI?.projects?.start(selectedProject.id);
    } catch (error) {
      console.error('Failed to start project:', error);
    }
  };

  const handleStop = async () => {
    if (!selectedProject) return;
    try {
      await window.electronAPI?.projects?.stop(selectedProject.id);
    } catch (error) {
      console.error('Failed to stop project:', error);
    }
  };

  const handleRemove = async () => {
    if (!selectedProject) return;
    if (confirm(`Remove "${selectedProject.name}" from LocalHub?`)) {
      try {
        await window.electronAPI?.projects?.remove(selectedProject.id);
        removeProjectFromStore(selectedProject.id);
        selectProject(null);
      } catch (error) {
        console.error('Failed to remove project:', error);
      }
    }
  };

  const handleToggleFavorite = async () => {
    if (!selectedProject) return;
    try {
      await window.electronAPI?.projects?.update(selectedProject.id, { favorite: !selectedProject.favorite });
      updateProject(selectedProject.id, { favorite: !selectedProject.favorite });
    } catch (error) {
      console.error('Failed to toggle favorite:', error);
    }
  };

  const handleClearLogs = () => {
    if (selectedProject) {
      clearLogs(selectedProject.id);
    }
  };

  if (!selectedProject) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-16 h-16 rounded-full border border-neutral-700 flex items-center justify-center mb-6">
          <FolderOpen className="size-8 text-neutral-500" />
        </div>
        <h2 className="text-xl font-medium text-white mb-2">No Project Selected</h2>
        <p className="text-neutral-500 max-w-md">
          Select a project from the sidebar or add a new one to get started.
        </p>
      </div>
    );
  }

  const fw = FRAMEWORK_INFO[selectedProject.framework] || FRAMEWORK_INFO.unknown;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-neutral-700 bg-neutral-800/50">
        <div className="flex items-center gap-4">
          <span className={cn(
            'w-2.5 h-2.5 rounded-full flex-shrink-0',
            selectedProject.status === 'running' && 'bg-emerald-500 animate-pulse',
            selectedProject.status === 'starting' && 'bg-yellow-500 animate-pulse',
            selectedProject.status === 'stopped' && 'bg-neutral-500',
            selectedProject.status === 'error' && 'bg-red-500'
          )} />
          <div>
            <h1 className="font-medium text-white">{selectedProject.name}</h1>
            <div className="flex items-center gap-2 text-xs text-neutral-500">
              <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-700 text-xs font-mono"
                style={{ color: fw.color }}>
                {fw.icon} {fw.label}
              </span>
              {selectedProject.port && (
                <span className="font-mono text-neutral-400">:{selectedProject.port}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Action Buttons */}
          <div className="flex items-center gap-1">
            {selectedProject.status === 'running' ? (
              <button
                onClick={handleStop}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 text-red-400 hover:bg-red-500/30 text-sm font-medium transition-colors"
              >
                <Pause size={14} />
                Stop
              </button>
            ) : (
              <button
                onClick={handleStart}
                disabled={selectedProject.status === 'starting'}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 text-sm font-medium transition-colors"
              >
                {selectedProject.status === 'starting' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Play size={14} />
                )}
                Start
              </button>
            )}
          </div>

          {/* Preview Mode Toggle */}
          <div className="flex items-center gap-1 border border-neutral-600 rounded-lg p-1 bg-neutral-700/50">
            <button
              onClick={() => setPreviewMode('iframe')}
              className={cn('px-3 py-1 rounded text-sm font-medium transition-colors', previewMode === 'iframe' ? 'bg-emerald-500/20 text-emerald-400' : 'text-neutral-400 hover:text-white')}
            >
              Iframe
            </button>
            <button
              onClick={() => setPreviewMode('external')}
              className={cn('px-3 py-1 rounded text-sm font-medium transition-colors', previewMode === 'external' ? 'bg-emerald-500/20 text-emerald-400' : 'text-neutral-400 hover:text-white')}
            >
              External
            </button>
          </div>

          <button
            onClick={() => selectedProject.port && window.open(`http://localhost:${selectedProject.port}`, '_blank')}
            disabled={!selectedProject.port || selectedProject.status !== 'running'}
            className="p-2 rounded-lg hover:bg-neutral-700 text-neutral-400 disabled:opacity-50"
            title="Open in new tab"
          >
            <ExternalLink size={18} />
          </button>

          <button
            onClick={() => setTerminalOpen(true)}
            className={cn(
              'p-2 rounded-lg transition-colors',
              terminalOpen ? 'bg-emerald-500/20 text-emerald-400' : 'hover:bg-neutral-700 text-neutral-400'
            )}
            title="Open terminal"
          >
            <Terminal size={18} />
          </button>

          <button
            onClick={handleToggleFavorite}
            className="p-2 rounded-lg hover:bg-neutral-700 text-neutral-400"
            title="Toggle favorite"
          >
            <Star size={18} className={selectedProject.favorite ? 'fill-yellow-400 text-yellow-400' : ''} />
          </button>

          <div className="relative">
            <button
              onClick={() => setShowMenu(showMenu === selectedProject.id ? null : selectedProject.id)}
              className="p-2 rounded-lg hover:bg-neutral-700 text-neutral-400"
            >
              <MoreVertical size={18} />
            </button>
            {showMenu === selectedProject.id && (
              <div className="absolute right-0 mt-1 w-48 bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl py-1 z-50">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(selectedProject.path);
                    setShowMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700"
                >
                  <Copy size={14} /> Copy Path
                </button>
                <button
                  onClick={() => {
                    window.electronAPI?.system?.openFolder(selectedProject.path);
                    setShowMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700"
                >
                  <FolderOpen size={14} /> Open Folder
                </button>
                <button
                  onClick={() => {
                    window.electronAPI?.system?.openEditor(selectedProject.path);
                    setShowMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-700"
                >
                  <RefreshCw size={14} /> Open in Editor
                </button>
                <hr className="my-1 border-neutral-700" />
                <button
                  onClick={handleRemove}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 size={14} /> Remove Project
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Preview */}
        <div className="flex-1 relative overflow-hidden">
          {iframeError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-8 bg-neutral-900 z-10">
              <AlertCircle className="size-12 text-red-500 mb-4" />
              <h3 className="text-lg font-medium text-white mb-2">Preview Unavailable</h3>
              <p className="text-neutral-500 text-center mb-6 max-w-md">
                The project is running but the iframe preview could not load. This may be due to CSP headers or the server not being ready.
              </p>
              <button
                onClick={() => selectedProject.port && window.open(`http://localhost:${selectedProject.port}`, '_blank')}
                className="px-4 py-2 bg-emerald-500 text-white rounded-lg font-medium hover:bg-emerald-600"
              >
                Open in Browser
              </button>
            </div>
          )}

          {!iframeLoaded && !iframeError && selectedProject.status === 'running' && (
            <div className="absolute inset-0 flex items-center justify-center bg-neutral-900 z-10">
              <div className="text-center">
                <Loader2 className="size-8 animate-spin text-emerald-500 mx-auto mb-3" />
                <p className="text-neutral-400">Loading preview...</p>
                <p className="text-xs text-neutral-600 mt-1">http://localhost:{selectedProject.port}</p>
              </div>
            </div>
          )}

          {selectedProject.status !== 'running' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-8 bg-neutral-900">
              <div className="w-16 h-16 rounded-full border border-neutral-700 flex items-center justify-center mb-4">
                <Terminal className="size-8 text-neutral-500" />
              </div>
              <h3 className="text-lg font-medium text-white mb-2">Project Stopped</h3>
              <p className="text-neutral-500 text-center mb-6 max-w-md">
                Click <span className="font-medium text-emerald-400">Start</span> to launch the development server.
              </p>
              <button
                onClick={handleStart}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-500 text-white rounded-lg font-medium hover:bg-emerald-600"
              >
                <Play size={16} />
                Start Project
              </button>
            </div>
          )}

          <iframe
            ref={iframeRef}
            src={selectedProject.status === 'running' && selectedProject.port ? `http://localhost:${selectedProject.port}` : 'about:blank'}
            onLoad={handleIframeLoad}
            onError={handleIframeError}
            className="w-full h-full border-0"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-presentation"
            style={{ display: selectedProject.status === 'running' ? 'block' : 'none' }}
          />
        </div>

        {/* Logs Panel */}
        <div className="w-80 border-l border-neutral-700 bg-neutral-800/50 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between p-3 border-b border-neutral-700">
            <h3 className="font-medium text-white text-sm">Logs</h3>
            <button
              onClick={handleClearLogs}
              className="text-xs text-neutral-500 hover:text-neutral-300 transition-colors"
            >
              Clear
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-1 font-mono text-xs">
            {logs.length === 0 ? (
              <p className="text-neutral-600 text-center py-8">No logs yet. Start the project to see output.</p>
            ) : (
              logs.map((log: LogEntry) => (
                <div
                  key={log.id}
                  className={cn(
                    'flex gap-2 whitespace-pre-wrap break-all',
                    log.type === 'stderr' && 'text-red-400',
                    log.type === 'exit' && 'text-yellow-500',
                    log.type === 'system' && 'text-neutral-500'
                  )}
                >
                  <span className="text-neutral-600 flex-shrink-0">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                  <span>{log.data}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
