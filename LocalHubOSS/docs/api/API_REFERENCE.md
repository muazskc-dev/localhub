# API Reference

> **Complete API documentation for LocalHub v1.0.0**

---

## Table of Contents

1. [Overview](#overview)
2. [IPC Channels](#ipc-channels)
3. [Renderer API](#renderer-api)
4. [Event System](#event-system)
5. [Type Definitions](#type-definitions)
6. [Error Codes](#error-codes)

---

## Overview

LocalHub uses **Electron IPC** (Inter-Process Communication) to bridge the renderer (React) and main (Node.js) processes. All communication follows a strict request-response pattern with typed payloads.

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    IPC COMMUNICATION                         │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Renderer Process              │  Main Process               │
│  ┌───────────────────┐         │  ┌───────────────────┐     │
│  │  React App        │         │  │  Node.js Services │     │
│  │                   │         │  │                   │     │
│  │  window.localhub │◄───────►│  │  ipcMain.handle() │     │
│  │  .process.start() │         │  │                   │     │
│  │  .projects.list() │         │  │  ProcessManager   │     │
│  │  .on('event')     │         │  │  ProjectStore     │     │
│  └───────────────────┘         │  │  PortManager      │     │
│           │                    │  └───────────────────┘     │
│           │ contextBridge       │                            │
│           ▼                    │                            │
│  ┌───────────────────┐         │                            │
│  │  Preload Script   │◄────────┘                            │
│  │  (Sandboxed)      │                                      │
│  └───────────────────┘                                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Channel Types

| Type | Pattern | Usage |
|------|---------|-------|
| **invoke** | `ipcRenderer.invoke(channel, ...args)` | Request-response (awaitable) |
| **send** | `ipcRenderer.send(channel, ...args)` | Fire-and-forget |
| **receive** | `ipcRenderer.on(channel, handler)` | Main → Renderer events |

---

## IPC Channels

### Channel Registry

All IPC channels are defined in `src/main/ipc/channels.ts`:

```typescript
// src/main/ipc/channels.ts

export const IPC_CHANNELS = {
    // ========== Process Management ==========
    'process:start': {
        direction: 'invoke',
        description: 'Start a project development server',
        parameters: ['projectId: string'],
        returns: 'ProcessResult',
    },
    'process:stop': {
        direction: 'invoke',
        description: 'Stop a running project',
        parameters: ['projectId: string'],
        returns: 'void',
    },
    'process:restart': {
        direction: 'invoke',
        description: 'Restart a project process',
        parameters: ['projectId: string'],
        returns: 'ProcessResult',
    },
    'process:status': {
        direction: 'invoke',
        description: 'Get current process status',
        parameters: ['projectId: string'],
        returns: 'ProcessStatus',
    },
    'process:list': {
        direction: 'invoke',
        description: 'List all running processes',
        parameters: [],
        returns: 'ProcessInfo[]',
    },
    'process:kill-all': {
        direction: 'invoke',
        description: 'Stop all running processes',
        parameters: [],
        returns: 'void',
    },

    // ========== Project Management ==========
    'project:add': {
        direction: 'invoke',
        description: 'Add a new project to LocalHub',
        parameters: ['path: string'],
        returns: 'Project',
    },
    'project:remove': {
        direction: 'invoke',
        description: 'Remove a project from LocalHub',
        parameters: ['id: string'],
        returns: 'void',
    },
    'project:list': {
        direction: 'invoke',
        description: 'List all registered projects',
        parameters: [],
        returns: 'Project[]',
    },
    'project:get': {
        direction: 'invoke',
        description: 'Get a single project by ID',
        parameters: ['id: string'],
        returns: 'Project | null',
    },
    'project:update': {
        direction: 'invoke',
        description: 'Update project properties',
        parameters: ['id: string', 'updates: Partial<Project>'],
        returns: 'Project',
    },
    'project:detect': {
        direction: 'invoke',
        description: 'Detect framework from project path',
        parameters: ['path: string'],
        returns: 'FrameworkDetection',
    },
    'project:open-dialog': {
        direction: 'invoke',
        description: 'Open native folder picker dialog',
        parameters: [],
        returns: 'string | null',
    },

    // ========== Port Management ==========
    'port:check': {
        direction: 'invoke',
        description: 'Check if a port is available',
        parameters: ['port: number'],
        returns: 'boolean',
    },
    'port:find': {
        direction: 'invoke',
        description: 'Find an available port',
        parameters: ['preferredPort?: number'],
        returns: 'number',
    },

    // ========== Settings ==========
    'settings:get': {
        direction: 'invoke',
        description: 'Get all settings',
        parameters: [],
        returns: 'Settings',
    },
    'settings:set': {
        direction: 'invoke',
        description: 'Update settings',
        parameters: ['updates: Partial<Settings>'],
        returns: 'Settings',
    },

    // ========== Window ==========
    'window:minimize': {
        direction: 'invoke',
        description: 'Minimize the main window',
        parameters: [],
        returns: 'void',
    },
    'window:maximize': {
        direction: 'invoke',
        description: 'Maximize/restore the main window',
        parameters: [],
        returns: 'void',
    },
    'window:close': {
        direction: 'invoke',
        description: 'Close the application',
        parameters: [],
        returns: 'void',
    },
    'window:is-maximized': {
        direction: 'invoke',
        description: 'Check if window is maximized',
        parameters: [],
        returns: 'boolean',
    },

    // ========== Events (Main → Renderer) ==========
    'process:started': {
        direction: 'send',
        description: 'Emitted when a process starts',
        payload: 'ProcessStartedPayload',
    },
    'process:stopped': {
        direction: 'send',
        description: 'Emitted when a process stops',
        payload: 'ProcessStoppedPayload',
    },
    'process:log': {
        direction: 'send',
        description: 'Log entry from a process',
        payload: 'LogEntry',
    },
    'process:error': {
        direction: 'send',
        description: 'Process error occurred',
        payload: 'ProcessErrorPayload',
    },
    'port:conflict': {
        direction: 'send',
        description: 'Port conflict detected',
        payload: 'PortConflictPayload',
    },
    'window:maximized-change': {
        direction: 'send',
        description: 'Window maximize state changed',
        payload: 'boolean',
    },
} as const;
```

---

## Renderer API

### Preload API (`window.localhub`)

The preload script exposes a typed API to the renderer process via `contextBridge`.

```typescript
// src/preload/index.ts

import { contextBridge, ipcRenderer } from 'electron';

// Type-safe API exposed to renderer
const api = {
    // Process operations
    process: {
        /**
         * Start a development server for a project
         * @param projectId - The ID of the project to start
         * @returns Process result with port and PID
         */
        start: (projectId: string): Promise<ProcessResult> =>
            ipcRenderer.invoke('process:start', projectId),

        /**
         * Stop a running development server
         * @param projectId - The ID of the project to stop
         */
        stop: (projectId: string): Promise<void> =>
            ipcRenderer.invoke('process:stop', projectId),

        /**
         * Restart a development server
         * @param projectId - The ID of the project to restart
         */
        restart: (projectId: string): Promise<ProcessResult> =>
            ipcRenderer.invoke('process:restart', projectId),

        /**
         * Get the status of a process
         * @param projectId - The ID of the project
         */
        getStatus: (projectId: string): Promise<ProcessStatus> =>
            ipcRenderer.invoke('process:status', projectId),

        /**
         * List all running processes
         */
        list: (): Promise<ProcessInfo[]> =>
            ipcRenderer.invoke('process:list'),

        /**
         * Kill all running processes
         */
        killAll: (): Promise<void> =>
            ipcRenderer.invoke('process:kill-all'),
    },

    // Project operations
    projects: {
        /**
         * Add a new project
         * @param path - Absolute path to project directory
         */
        add: (path: string): Promise<Project> =>
            ipcRenderer.invoke('project:add', path),

        /**
         * Remove a project
         * @param id - Project ID to remove
         */
        remove: (id: string): Promise<void> =>
            ipcRenderer.invoke('project:remove', id),

        /**
         * List all registered projects
         */
        list: (): Promise<Project[]> =>
            ipcRenderer.invoke('project:list'),

        /**
         * Get a single project
         * @param id - Project ID
         */
        get: (id: string): Promise<Project | null> =>
            ipcRenderer.invoke('project:get', id),

        /**
         * Update project properties
         * @param id - Project ID
         * @param updates - Fields to update
         */
        update: (id: string, updates: Partial<Project>): Promise<Project> =>
            ipcRenderer.invoke('project:update', id, updates),

        /**
         * Detect framework from path
         * @param path - Project path
         */
        detect: (path: string): Promise<FrameworkDetection> =>
            ipcRenderer.invoke('project:detect', path),

        /**
         * Open native folder picker
         */
        openDialog: (): Promise<string | null> =>
            ipcRenderer.invoke('project:open-dialog'),
    },

    // Port operations
    port: {
        /**
         * Check if a port is available
         * @param port - Port number to check
         */
        check: (port: number): Promise<boolean> =>
            ipcRenderer.invoke('port:check', port),

        /**
         * Find an available port
         * @param preferredPort - Preferred port (optional)
         */
        find: (preferredPort?: number): Promise<number> =>
            ipcRenderer.invoke('port:find', preferredPort),
    },

    // Settings
    settings: {
        /**
         * Get all settings
         */
        get: (): Promise<Settings> =>
            ipcRenderer.invoke('settings:get'),

        /**
         * Update settings
         * @param updates - Settings to update
         */
        set: (updates: Partial<Settings>): Promise<Settings> =>
            ipcRenderer.invoke('settings:set', updates),
    },

    // Window controls
    window: {
        minimize: (): Promise<void> =>
            ipcRenderer.invoke('window:minimize'),
        maximize: (): Promise<void> =>
            ipcRenderer.invoke('window:maximize'),
        close: (): Promise<void> =>
            ipcRenderer.invoke('window:close'),
        isMaximized: (): Promise<boolean> =>
            ipcRenderer.invoke('window:is-maximized'),
    },

    // Event subscriptions
    on: <T>(channel: string, callback: (payload: T) => void): (() => void) => {
        const validChannels = [
            'process:started',
            'process:stopped',
            'process:log',
            'process:error',
            'port:conflict',
            'window:maximized-change',
        ] as const;

        if (!validChannels.includes(channel as any)) {
            console.warn(`Invalid channel: ${channel}`);
            return () => {};
        }

        const handler = (_event: Electron.IpcRendererEvent, payload: T) => {
            callback(payload);
        };

        ipcRenderer.on(channel, handler);

        // Return unsubscribe function
        return () => {
            ipcRenderer.removeListener(channel, handler);
        };
    },

    /**
     * Subscribe to an event once
     */
    once: <T>(channel: string): Promise<T> => {
        return new Promise((resolve) => {
            ipcRenderer.once(channel, (_event, payload) => {
                resolve(payload);
            });
        });
    },
};

// Expose in main world
contextBridge.exposeInMainWorld('localhub', api);

// Type declaration for window object
export type LocalHubAPI = typeof api;
```

### Renderer Usage Examples

```typescript
// src/renderer/hooks/useProjects.ts

import { useEffect, useState, useCallback } from 'react';
import type { Project, FrameworkDetection } from '@/types';

export function useProjects() {
    const [projects, setProjects] = useState<Project[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<Error | null>(null);

    // Fetch all projects
    const fetchProjects = useCallback(async () => {
        try {
            setLoading(true);
            const list = await window.localhub.projects.list();
            setProjects(list);
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err : new Error('Failed to fetch projects'));
        } finally {
            setLoading(false);
        }
    }, []);

    // Add a new project
    const addProject = useCallback(async (path: string) => {
        const project = await window.localhub.projects.add(path);
        setProjects((prev) => [...prev, project]);
        return project;
    }, []);

    // Remove a project
    const removeProject = useCallback(async (id: string) => {
        await window.localhub.projects.remove(id);
        setProjects((prev) => prev.filter((p) => p.id !== id));
    }, []);

    // Update a project
    const updateProject = useCallback(async (id: string, updates: Partial<Project>) => {
        const updated = await window.localhub.projects.update(id, updates);
        setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
        return updated;
    }, []);

    // Initial fetch
    useEffect(() => {
        fetchProjects();
    }, [fetchProjects]);

    return {
        projects,
        loading,
        error,
        addProject,
        removeProject,
        updateProject,
        refetch: fetchProjects,
    };
}
```

```typescript
// src/renderer/hooks/useProcess.ts

import { useEffect, useCallback } from 'react';
import { useProcessStore } from '@/stores/processStore';
import { useProjectsStore } from '@/stores/projectStore';

export function useProcess(projectId: string) {
    const { status, port, pid, logs, startProcess, stopProcess, restartProcess, clearLogs } =
        useProcessStore();
    const project = useProjectsStore((s) => s.projects.find((p) => p.id === projectId));

    // Subscribe to process events
    useEffect(() => {
        const unsubStarted = window.localhub.on('process:started', (payload) => {
            if (payload.projectId === projectId) {
                useProcessStore.getState().setStatus(projectId, 'running', payload.port, payload.pid);
            }
        });

        const unsubStopped = window.localhub.on('process:stopped', (payload) => {
            if (payload.projectId === projectId) {
                useProcessStore.getState().setStatus(projectId, 'stopped');
            }
        });

        const unsubLog = window.localhub.on('process:log', (payload) => {
            if (payload.projectId === projectId) {
                useProcessStore.getState().appendLog(projectId, payload);
            }
        });

        const unsubError = window.localhub.on('process:error', (payload) => {
            if (payload.projectId === projectId) {
                useProcessStore.getState().setStatus(projectId, 'error');
                useProcessStore.getState().appendLog(projectId, {
                    id: crypto.randomUUID(),
                    level: 'error',
                    content: payload.error,
                    timestamp: Date.now(),
                });
            }
        });

        return () => {
            unsubStarted();
            unsubStopped();
            unsubLog();
            unsubError();
        };
    }, [projectId]);

    const start = useCallback(async () => {
        await startProcess(projectId);
    }, [projectId, startProcess]);

    const stop = useCallback(async () => {
        await stopProcess(projectId);
    }, [projectId, stopProcess]);

    const restart = useCallback(async () => {
        await restartProcess(projectId);
    }, [projectId, restartProcess]);

    return {
        status,
        port,
        pid,
        logs,
        project,
        start,
        stop,
        restart,
        clearLogs: () => clearLogs(projectId),
    };
}
```

---

## Event System

### Event Payload Types

```typescript
// src/main/types/events.ts

/**
 * Process started event
 * Emitted when a development server successfully starts
 */
interface ProcessStartedPayload {
    projectId: string;
    pid: number;
    port: number;
    url: string;
    framework: string;
    timestamp: number;
}

/**
 * Process stopped event
 * Emitted when a development server stops
 */
interface ProcessStoppedPayload {
    projectId: string;
    exitCode: number | null;
    signal?: string;
    reason: 'manual' | 'auto' | 'crash';
    timestamp: number;
}

/**
 * Process error event
 * Emitted when a process encounters an error
 */
interface ProcessErrorPayload {
    projectId: string;
    error: string;
    stack?: string;
    timestamp: number;
}

/**
 * Port conflict event
 * Emitted when the requested port is unavailable
 */
interface PortConflictPayload {
    projectId: string;
    requestedPort: number;
    conflictingPort: number;
    resolution: 'switched' | 'failed';
    newPort?: number;
    timestamp: number;
}

/**
 * Framework detected event
 * Emitted when framework detection completes
 */
interface FrameworkDetectedPayload {
    projectId: string;
    framework: string;
    confidence: number;
    command: string;
    defaultPort: number;
}
```

### Event Usage in React

```tsx
// components/ProjectCard.tsx

import { useEffect, useCallback } from 'react';
import { useProcess } from '@/hooks/useProcess';

interface ProjectCardProps {
    project: Project;
    onSelect: (id: string) => void;
    isSelected: boolean;
}

export function ProjectCard({ project, onSelect, isSelected }: ProjectCardProps) {
    const { status, start, stop, logs } = useProcess(project.id);

    // Handle global events for this project
    useEffect(() => {
        const unsubscribe = window.localhub.on('port:conflict', (payload) => {
            if (payload.projectId === project.id && payload.resolution === 'switched') {
                console.log(`Port switched from ${payload.requestedPort} to ${payload.newPort}`);
            }
        });

        return unsubscribe;
    }, [project.id]);

    return (
        <div
            className={`project-card ${isSelected ? 'selected' : ''}`}
            onClick={() => onSelect(project.id)}
        >
            <div className="flex items-center justify-between">
                <span className="font-medium">{project.name}</span>
                <StatusBadge status={status} />
            </div>
            {status === 'running' && (
                <div className="mt-2">
                    <span className="text-sm text-[var(--color-text-muted)]">
                        localhost:{project.preferredPort}
                    </span>
                </div>
            )}
        </div>
    );
}
```

---

## Type Definitions

### Core Types

```typescript
// src/renderer/types/project.ts

/**
 * Project entity
 * Represents a registered development project
 */
interface Project {
    /** Unique identifier */
    id: string;
    /** Display name */
    name: string;
    /** Absolute path to project directory */
    path: string;
    /** Detected framework */
    framework: Framework;
    /** Command to run dev server */
    command: string;
    /** Preferred port number */
    preferredPort: number;
    /** Whether project is favorited */
    isFavorite: boolean;
    /** Last opened timestamp */
    lastOpened: number | null;
    /** Creation timestamp */
    createdAt: number;
    /** Last modified timestamp */
    updatedAt: number;
}

/**
 * Supported frameworks
 */
type Framework =
    | 'React'
    | 'Next.js'
    | 'Vue'
    | 'React + Vite'
    | 'Flutter Web'
    | 'Node.js'
    | 'Unknown';

/**
 * Framework detection result
 */
interface FrameworkDetection {
    framework: Framework;
    confidence: number;
    command: string;
    defaultPort: number;
    metadata?: Record<string, unknown>;
}
```

```typescript
// src/renderer/types/process.ts

/**
 * Process status enumeration
 */
type ProcessStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

/**
 * Process information
 */
interface ProcessInfo {
    projectId: string;
    pid: number;
    port: number;
    url: string;
    status: ProcessStatus;
    startTime: number;
}

/**
 * Process start result
 */
interface ProcessResult {
    success: boolean;
    pid?: number;
    port?: number;
    url?: string;
    error?: string;
}
```

```typescript
// src/renderer/types/settings.ts

/**
 * Application settings
 */
interface Settings {
    /** UI theme */
    theme: 'dark' | 'light' | 'system';
    /** Focus mode enabled */
    focusMode: boolean;
    /** Auto-stop previous project on switch */
    autoStop: boolean;
    /** Default browser for opening URLs */
    defaultBrowser: 'system' | 'chrome' | 'firefox' | 'edge' | 'safari';
    /** Port range for allocation */
    portRange: {
        min: number;
        max: number;
    };
    /** Projects directory */
    projectsDirectory?: string;
    /** Telemetry enabled (future) */
    telemetry: boolean;
}

/**
 * Default settings
 */
const DEFAULT_SETTINGS: Settings = {
    theme: 'dark',
    focusMode: true,
    autoStop: true,
    defaultBrowser: 'system',
    portRange: {
        min: 3000,
        max: 9999,
    },
    telemetry: false,
};
```

```typescript
// src/renderer/types/log.ts

/**
 * Log entry severity level
 */
type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'system';

/**
 * Log entry from a process
 */
interface LogEntry {
    /** Unique identifier */
    id: string;
    /** Associated project ID */
    projectId: string;
    /** Log level */
    level: LogLevel;
    /** Raw log content */
    content: string;
    /** Timestamp */
    timestamp: number;
    /** Parsed URL if present */
    url?: string;
    /** Parsed error if level is error */
    error?: {
        message: string;
        stack?: string;
    };
}
```

### Window Type Declaration

```typescript
// src/renderer/types/global.d.ts

import type { LocalHubAPI } from '@/preload/api';

declare global {
    interface Window {
        localhub: LocalHubAPI;
    }
}

export {};
```

---

## Error Codes

### Error Categories

```typescript
// src/main/types/errors.ts

export enum ErrorCategory {
    // Process errors
    PROCESS_SPAWN_FAILED = 'PROCESS_SPAWN_FAILED',
    PROCESS_CRASHED = 'PROCESS_CRASHED',
    PROCESS_NOT_FOUND = 'PROCESS_NOT_FOUND',
    PROCESS_ALREADY_RUNNING = 'PROCESS_ALREADY_RUNNING',

    // Port errors
    PORT_OCCUPIED = 'PORT_OCCUPIED',
    PORT_RANGE_EXHAUSTED = 'PORT_RANGE_EXHAUSTED',
    PORT_INVALID = 'PORT_INVALID',

    // Project errors
    PROJECT_NOT_FOUND = 'PROJECT_NOT_FOUND',
    PROJECT_ALREADY_EXISTS = 'PROJECT_ALREADY_EXISTS',
    PROJECT_PATH_INVALID = 'PROJECT_PATH_INVALID',
    PROJECT_PATH_NOT_ACCESSIBLE = 'PROJECT_PATH_NOT_ACCESSIBLE',

    // Detection errors
    DETECTION_FAILED = 'DETECTION_FAILED',
    DETECTION_TIMEOUT = 'DETECTION_TIMEOUT',

    // IPC errors
    IPC_HANDLER_ERROR = 'IPC_HANDLER_ERROR',
    IPC_TIMEOUT = 'IPC_TIMEOUT',
    IPC_CHANNEL_INVALID = 'IPC_CHANNEL_INVALID',

    // Settings errors
    SETTINGS_READ_FAILED = 'SETTINGS_READ_FAILED',
    SETTINGS_WRITE_FAILED = 'SETTINGS_WRITE_FAILED',
    SETTINGS_VALIDATION_FAILED = 'SETTINGS_VALIDATION_FAILED',
}
```

### Error Response Format

```typescript
/**
 * Standard error response for IPC calls
 */
interface APIError {
    code: ErrorCategory;
    message: string;
    details?: string;
    recoverable: boolean;
    context?: Record<string, unknown>;
}

/**
 * Error response helper
 */
function createError(
    category: ErrorCategory,
    message: string,
    options?: {
        details?: string;
        recoverable?: boolean;
        context?: Record<string, unknown>;
    }
): APIError {
    return {
        code: category,
        message,
        details: options?.details,
        recoverable: options?.recoverable ?? true,
        context: options?.context,
    };
}
```

### Error Handling Examples

```typescript
// Main process - IPC handler with error handling
ipcMain.handle('process:start', async (event, projectId: string) => {
    try {
        // Validate input
        if (!projectId) {
            throw createError(
                ErrorCategory.PROCESS_NOT_FOUND,
                'Project ID is required',
                { recoverable: false }
            );
        }

        // Get project
        const project = await projectStore.get(projectId);
        if (!project) {
            throw createError(
                ErrorCategory.PROJECT_NOT_FOUND,
                `Project not found: ${projectId}`,
                { context: { projectId } }
            );
        }

        // Check if already running
        const existing = processManager.getByProjectId(projectId);
        if (existing && existing.status === 'running') {
            throw createError(
                ErrorCategory.PROCESS_ALREADY_RUNNING,
                `Project is already running on port ${existing.port}`,
                { context: { port: existing.port } }
            );
        }

        // Start process
        const result = await processManager.start(project);

        return {
            success: true,
            ...result,
        };
    } catch (error) {
        if (isAPIError(error)) {
            throw error;
        }
        throw createError(
            ErrorCategory.PROCESS_SPAWN_FAILED,
            'Failed to start process',
            {
                details: error instanceof Error ? error.message : String(error),
                recoverable: true,
            }
        );
    }
});
```

```typescript
// Renderer process - Error handling
async function handleStart(projectId: string) {
    try {
        const result = await window.localhub.process.start(projectId);
        if (result.success) {
            showNotification({
                type: 'success',
                message: `Started on localhost:${result.port}`,
            });
        }
    } catch (error) {
        if (isAPIError(error)) {
            showNotification({
                type: 'error',
                message: error.message,
                details: error.details,
            });

            // Handle specific errors
            if (error.code === ErrorCategory.PORT_OCCUPIED) {
                // Offer to find alternative port
                const newPort = await window.localhub.port.find();
                // Retry with new port...
            }
        } else {
            showNotification({
                type: 'error',
                message: 'An unexpected error occurred',
            });
        }
    }
}
```

---

## Next Steps

- [ARCHITECTURE.md](../architecture/ARCHITECTURE.md) - System architecture
- [TECHNICAL_SPECIFICATION.md](../technical/TECHNICAL_SPECIFICATION.md) - Implementation details
- [CONTRIBUTING.md](../../CONTRIBUTING.md) - Contribution guidelines
