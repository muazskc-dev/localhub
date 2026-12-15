'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, RefreshCw, Loader2, WifiOff, AlertTriangle, CheckCircle, Code } from 'lucide-react';
import { useProjectStore, useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export function Preview() {
  const { selectedProjectId } = useProjectStore();
  const { previewMode, setPreviewMode } = useUIStore();
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeError, setIframeError] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const project = useProjectStore(s => s.projects.find(p => p.id === selectedProjectId));

  const url = project?.status === 'running' && project?.port
    ? `http://localhost:${project.port}`
    : 'about:blank';

  useEffect(() => {
    if (!iframeRef.current || !project) return;

    const handleLoad = () => {
      setIframeLoaded(true);
      setIframeError(false);
    };

    const handleError = () => {
      setIframeError(true);
      setIframeLoaded(false);
    };

    iframeRef.current.addEventListener('load', handleLoad);
    iframeRef.current.addEventListener('error', handleError);

    return () => {
      iframeRef.current?.removeEventListener('load', handleLoad);
      iframeRef.current?.removeEventListener('error', handleError);
    };
  }, [url, project]);

  if (!project) {
    return (
      <div className="flex-1 flex items-center justify-center bg-bg-secondary">
        <div className="text-center p-8">
          <div className="w-16 h-16 rounded-full border border-border-primary flex items-center justify-center mx-auto mb-4">
            <Code className="size-8 text-text-muted" />
          </div>
          <h3 className="text-lg font-medium text-text-primary mb-2">No Project Selected</h3>
          <p className="text-text-muted">Select a project from the sidebar to preview</p>
        </div>
      </div>
    );
  }

  if (project.status !== 'running') {
    return (
      <div className="flex-1 flex items-center justify-center bg-bg-secondary">
        <div className="text-center p-8">
          <div className="w-16 h-16 rounded-full border border-border-primary flex items-center justify-center mx-auto mb-4">
            <Loader2 className="size-8 text-text-muted" />
          </div>
          <h3 className="text-lg font-medium text-text-primary mb-2">Project Stopped</h3>
          <p className="text-text-muted mb-6 max-w-md">
            Click <span className="font-medium text-accent-primary">Start</span> in the sidebar to launch the development server.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-bg-secondary">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border-primary bg-bg-tertiary/50">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-bg-primary border border-border-primary">
            <span className="text-xs text-text-muted font-mono">http://localhost:</span>
            <span className="text-xs font-mono text-text-primary">{project.port}</span>
          </div>
          <span className={cn(
            'px-2 py-0.5 text-xs font-medium rounded-full',
            iframeLoaded && !iframeError ? 'bg-accent-bg text-accent-primary' : 'bg-warning-bg text-warning-primary'
          )}>
            {iframeLoaded && !iframeError ? 'Loaded' : iframeError ? 'Error' : 'Loading...'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => window.open(url, '_blank')}
            className="p-2 rounded hover:bg-bg-hover text-text-muted hover:text-text-primary transition-colors"
            title="Open in new tab"
          >
            <ExternalLink size={16} />
          </button>
          <button
            onClick={() => setPreviewMode('external')}
            className="p-2 rounded hover:bg-bg-hover text-text-muted hover:text-text-primary transition-colors"
            title="Open in external browser"
          >
            <Maximize2 size={16} />
          </button>
          <button
            onClick={() => iframeRef.current?.contentWindow?.location?.reload()}
            className="p-2 rounded hover:bg-bg-hover text-text-muted hover:text-text-primary transition-colors"
            title="Refresh"
            disabled={!iframeLoaded}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden">
        {iframeLoaded && !iframeError ? (
          <iframe
            ref={iframeRef}
            src={url}
            className="w-full h-full border-0"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-presentation allow-top-navigation-by-user-activation"
            allow="camera; microphone; geolocation; payment; usb; xr-spatial-tracking"
            loading="eager"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-bg-secondary p-8">
            {iframeError ? (
              <div className="text-center">
                <div className="w-16 h-16 rounded-full border border-danger-primary/30 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle className="size-8 text-danger-primary" />
                </div>
                <h3 className="text-lg font-medium text-text-primary mb-2">Failed to Load Preview</h3>
                <p className="text-text-muted mb-6 max-w-md">
                  The development server might not be ready yet, or the port may have changed.
                </p>
                <button
                  onClick={() => iframeRef.current?.contentWindow?.location?.reload()}
                  className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary font-medium hover:bg-accent-secondary"
                >
                  <RefreshCw size={16} className="inline mr-1" /> Retry
                </button>
              </div>
            ) : (
              <div className="text-center">
                <Loader2 className="size-8 animate-spin text-accent-primary mx-auto mb-3" />
                <p className="text-text-secondary">Loading preview...</p>
                <p className="text-xs text-text-muted mt-1">http://localhost:{project.port}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}