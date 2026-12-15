# Plugin System

> **Future plugin architecture for LocalHub v2.0.0+**

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Plugin Manifest](#plugin-manifest)
4. [Plugin API](#plugin-api)
5. [Lifecycle Hooks](#lifecycle-hooks)
6. [Security Model](#security-model)
7. [Distribution](#distribution)

---

## Overview

LocalHub's plugin system enables developers to extend functionality without modifying the core application. Plugins are self-contained packages that can add:

- **Custom framework support** (Ruby on Rails, Django, Laravel)
- **Additional integrations** (Docker, Kubernetes, Cloud providers)
- **UI extensions** (Custom panels, widgets)
- **Tool integrations** (Linters, formatters, debuggers)

### Design Goals

1. **Sandboxed Execution** - Plugins run in isolation
2. **Minimal API Surface** - Expose only what's necessary
3. **Type-Safe** - Full TypeScript support for plugin development
4. **Hot Reload** - Update plugins without restart

---

## Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph Core["LocalHub Core"]
        App[Application]
        PluginMgr[Plugin Manager]
        Sandbox[Sandbox Manager]
        EventBus[Event Bus]
    end

    subgraph Plugin["Plugin Environment"]
        PluginA[Plugin A]
        PluginB[Plugin B]
        PluginC[Plugin C]
    end

    subgraph Services["Service Layer"]
        FileService[File System API]
        ProcessService[Process API]
        NetworkService[Network API]
        UIService[UI API]
    end

    App --> PluginMgr
    PluginMgr --> Sandbox
    Sandbox <--> PluginA
    Sandbox <--> PluginB
    Sandbox <--> PluginC
    PluginA --> Services
    PluginB --> Services
    PluginC --> Services
    Services --> EventBus
```

### Plugin Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DISCOVERED: Plugin found
    DISCOVERED --> VALIDATING: Load manifest
    VALIDATING --> VALIDATED: Manifest valid
    VALIDATING --> INVALID: Manifest invalid
    VALIDATED --> INSTALLING: User approves
    INSTALLING --> INSTALLED: Files copied
    INSTALLED --> LOADING: App starts
    LOADING --> ACTIVATED: onActivate called
    ACTIVATED --> RUNNING: Plugin active
    RUNNING --> DEACTIVATING: onDeactivate called
    DEACTIVATING --> INSTALLED: Cleanup done
    RUNNING --> ERROR: Runtime error
    ERROR --> DEACTIVATING: Error handled
    INVALID --> [*]: Installation rejected
```

---

## Plugin Manifest

Every plugin requires a `manifest.json` in its root directory.

### Manifest Schema

```typescript
// Plugin manifest type definition
interface PluginManifest {
    /** Plugin identifier (kebab-case, unique) */
    id: string;
    /** Human-readable name */
    name: string;
    /** Plugin version (semver) */
    version: string;
    /** Plugin description */
    description?: string;
    /** Plugin author */
    author?: {
        name: string;
        email?: string;
        url?: string;
    };
    /** Plugin category */
    category: 'framework' | 'integration' | 'ui' | 'tool' | 'other';
    /** Required LocalHub version (semver range) */
    localhubVersion: string;
    /** Entry point file */
    main: string;
    /** Plugin permissions */
    permissions: Permission[];
    /** Lifecycle hooks */
    hooks?: HookManifest[];
    /** UI contributions */
    contributions?: ContributionManifest[];
    /** Dependencies on other plugins */
    dependencies?: Record<string, string>;
}

type Permission =
    | 'fs:read'
    | 'fs:write'
    | 'process:spawn'
    | 'process:kill'
    | 'network:http'
    | 'network:ports'
    | 'ui:panel'
    | 'ui:widget'
    | 'settings:read'
    | 'settings:write';
```

### Example Manifest

```json
{
    "id": "docker-dev-support",
    "name": "Docker Dev Support",
    "version": "1.0.0",
    "description": "Run projects inside Docker containers",
    "author": {
        "name": "Acme Corp",
        "email": "plugins@acme.dev"
    },
    "category": "integration",
    "localhubVersion": ">=2.0.0",
    "main": "dist/index.js",
    "permissions": [
        "fs:read",
        "process:spawn",
        "process:kill"
    ],
    "hooks": {
        "beforeStart": "./hooks/beforeStart.ts",
        "afterStop": "./hooks/afterStop.ts"
    },
    "contributions": {
        "projectActions": [
            {
                "id": "docker-run",
                "label": "Run in Docker",
                "icon": "docker",
                "action": "./actions/dockerRun.ts"
            }
        ]
    }
}
```

---

## Plugin API

### Core API

Plugins receive a context object when activated:

```typescript
// Plugin context type
interface PluginContext {
    /** Plugin's assigned ID */
    id: string;
    /** Plugin's metadata from manifest */
    manifest: PluginManifest;
    /** Storage for plugin-specific data */
    storage: PluginStorage;
    /** Logger for plugin output */
    logger: PluginLogger;
    /** API for interacting with LocalHub */
    api: LocalHubAPI;
}

interface PluginStorage {
    /** Get a value */
    get<T>(key: string): T | undefined;
    /** Set a value */
    set<T>(key: string, value: T): void;
    /** Delete a value */
    delete(key: string): void;
    /** Get all keys */
    keys(): string[];
    /** Clear all data */
    clear(): void;
}

interface PluginLogger {
    debug(message: string, ...args: unknown[]): void;
    info(message: string, ...args: unknown[]): void;
    warn(message: string, ...args: unknown[]): void;
    error(message: string, ...args: unknown[]): void;
}
```

### LocalHub API for Plugins

```typescript
// API available to plugins
interface LocalHubAPI {
    // Project operations
    projects: {
        list(): Promise<Project[]>;
        get(id: string): Promise<Project | null>;
        add(path: string, options?: { framework?: string }): Promise<Project>;
        remove(id: string): Promise<void>;
        update(id: string, updates: Partial<Project>): Promise<Project>;
    };

    // Process operations
    processes: {
        start(projectId: string, options?: StartOptions): Promise<ProcessResult>;
        stop(projectId: string): Promise<void>;
        restart(projectId: string): Promise<ProcessResult>;
        getStatus(projectId: string): Promise<ProcessStatus>;
        getLogs(projectId: string): Promise<LogEntry[]>;
    };

    // Framework detection
    frameworks: {
        detect(path: string): Promise<FrameworkDetection>;
        register(rules: FrameworkRule[]): void;
        unregister(id: string): void;
    };

    // Event system
    events: {
        on<T>(event: string, handler: (payload: T) => void): () => void;
        once<T>(event: string): Promise<T>;
        emit(event: string, payload: unknown): void;
    };

    // UI contributions
    ui: {
        registerPanel(config: PanelConfig): () => void;
        registerAction(config: ActionConfig): () => void;
        showNotification(config: NotificationConfig): void;
        openUrl(url: string): void;
    };

    // Settings
    settings: {
        get(): Promise<Settings>;
        update(updates: Partial<Settings>): Promise<Settings>;
    };
}
```

### Example Plugin

```typescript
// Example: Docker Dev Support Plugin

import type { Plugin, StartOptions, ProcessResult } from '@localhub/plugin-sdk';

export default class DockerPlugin implements Plugin {
    private context: PluginContext;

    async activate(context: PluginContext): Promise<void> {
        this.context = context;

        // Register custom start handler
        this.context.api.processes.onBeforeStart(async (project, options) => {
            const hasDockerfile = await this.hasDockerfile(project.path);
            if (hasDockerfile && options?.useDocker) {
                return this.startInDocker(project, options);
            }
            return null; // Let LocalHub handle normally
        });

        this.context.logger.info('Docker Dev Support activated');
    }

    async deactivate(): Promise<void> {
        this.context.logger.info('Docker Dev Support deactivated');
    }

    private async hasDockerfile(path: string): Promise<boolean> {
        try {
            await this.context.api.projects.get
            const dockerfile = path.join('Dockerfile');
            return true;
        } catch {
            return false;
        }
    }

    private async startInDocker(
        project: Project,
        options: StartOptions
    ): Promise<ProcessResult | null> {
        this.context.logger.info(`Starting ${project.name} in Docker`);

        const containerName = `localhub-${project.id}`;

        // Build and run container
        await this.context.api.processes.spawn({
            command: 'docker',
            args: ['compose', 'up', '-d'],
            cwd: project.path,
        });

        return {
            success: true,
            port: 3000,
            url: `http://localhost:3000`,
        };
    }
}
```

---

## Lifecycle Hooks

### Available Hooks

| Hook | Timing | Purpose |
|------|--------|---------|
| `onAppStart` | After app initializes | Initialize plugin state |
| `onAppQuit` | Before app closes | Cleanup resources |
| `onProjectAdded` | After project added | Custom project setup |
| `onProjectRemoved` | Before project removed | Cleanup project data |
| `onBeforeStart` | Before dev server starts | Modify/start behavior |
| `onAfterStart` | After dev server starts | Post-start actions |
| `onBeforeStop` | Before dev server stops | Graceful shutdown |
| `onAfterStop` | After dev server stops | Cleanup actions |
| `onPortConflict` | On port conflict | Custom resolution |
| `onLogReceived` | On log entry | Filter/modify logs |

### Hook Definitions

```typescript
// Hook type definitions
type AppStartHook = () => Promise<void> | void;
type AppQuitHook = () => Promise<void> | void;

type ProjectAddedHook = (project: Project) => Promise<void> | void;
type ProjectRemovedHook = (project: Project) => Promise<void> | void;

type BeforeStartHook = (
    project: Project,
    options: StartOptions
) => Promise<ProcessResult | null | void>;

type AfterStartHook = (
    project: Project,
    result: ProcessResult
) => Promise<void> | void;

type BeforeStopHook = (project: Project) => Promise<void> | void;
type AfterStopHook = (
    project: Project,
    exitCode: number | null
) => Promise<void> | void;

type PortConflictHook = (
    project: Project,
    requestedPort: number,
    conflict: number
) => Promise<{ action: 'retry' | 'skip' | 'switch'; newPort?: number }>;

type LogReceivedHook = (
    project: Project,
    entry: LogEntry
) => Promise<LogEntry | null>;
```

---

## Security Model

### Permission System

Plugins declare required permissions in manifest:

```json
{
    "permissions": [
        "fs:read",
        "process:spawn"
    ]
}
```

### Permission Categories

| Permission | Description | Risk Level |
|------------|-------------|------------|
| `fs:read` | Read files in project directories | Low |
| `fs:write` | Write files in project directories | Medium |
| `process:spawn` | Execute commands | High |
| `process:kill` | Terminate processes | High |
| `network:http` | Make HTTP requests | Medium |
| `network:ports` | Bind to network ports | High |
| `ui:panel` | Add UI panels | Low |
| `ui:widget` | Add widgets | Low |
| `settings:read` | Read app settings | Low |
| `settings:write` | Modify app settings | High |

### Sandbox Enforcement

```typescript
// Sandbox implementation
class PluginSandbox {
    private vm: VM;
    private permissions: Set<Permission>;

    async load(pluginPath: string, manifest: PluginManifest): Promise<void> {
        // Verify permissions
        this.permissions = new Set(manifest.permissions);

        // Create restricted file system
        const fs = this.createRestrictedFS(manifest.permissions);

        // Create restricted process API
        const process = this.createRestrictedProcess(manifest.permissions);

        // Create VM context
        const context = {
            console: this.createLogger(pluginPath),
            setTimeout,
            setInterval,
            fs,
            process,
            ...pluginAPI,
        };

        this.vm = new VM({ context, timeout: 5000 });
    }

    private createRestrictedFS(permissions: Permission[]): FileSystemAPI {
        if (!permissions.includes('fs:read') && !permissions.includes('fs:write')) {
            throw new Error('No file system permissions');
        }

        return {
            read: permissions.includes('fs:read') ? this.readFile.bind(this) : undefined,
            write: permissions.includes('fs:write') ? this.writeFile.bind(this) : undefined,
            exists: this.exists.bind(this),
        };
    }
}
```

---

## Distribution

### Plugin Directory

User-installed plugins are stored in:

```
~/.localhub/plugins/
├── docker-dev-support/
│   ├── manifest.json
│   └── dist/
├── rails-dev-support/
│   ├── manifest.json
│   └── dist/
└── localhub.config.json
```

### Plugin Discovery

1. **Built-in** - Bundled with LocalHub installation
2. **User-installed** - In `~/.localhub/plugins/`
3. **Marketplace** - Downloaded from plugin registry (future)

### Plugin Registry API (Future)

```typescript
// Plugin registry endpoints
interface PluginRegistryAPI {
    // Search plugins
    search(query: string, filters?: SearchFilters): Promise<PluginListing[]>;

    // Get plugin details
    get(id: string): Promise<PluginDetail>;

    // Download plugin
    download(id: string, version?: string): Promise<Buffer>;

    // Publish plugin
    publish(manifest: PluginManifest, package: Buffer): Promise<void>;

    // Update check
    checkUpdates(): Promise<UpdateInfo[]>;
}
```

---

## Next Steps

- [VISION.md](../about/VISION.md) - Project philosophy
- [ROADMAP.md](../roadmap/ROADMAP.md) - v2.0 plugin system timeline
