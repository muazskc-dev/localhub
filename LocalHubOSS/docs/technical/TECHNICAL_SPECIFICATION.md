# Technical Specification

> **Complete technical specifications for LocalHub v1.0.0**

---

## Table of Contents

1. [Technology Stack](#technology-stack)
2. [Project Structure](#project-structure)
3. [File Descriptions](#file-descriptions)
4. [Code Standards](#code-standards)
5. [TypeScript Configuration](#typescript-configuration)
6. [Build Configuration](#build-configuration)
7. [Performance Benchmarks](#performance-benchmarks)
8. [Memory Optimization](#memory-optimization)
9. [Process Lifecycle](#process-lifecycle)
10. [Error Handling](#error-handling)
11. [Logging Architecture](#logging-architecture)
12. [Testing Strategy](#testing-strategy)

---

## Technology Stack

### Core Technologies

| Category | Technology | Version | Purpose |
|----------|------------|---------|---------|
| **Desktop Runtime** | Electron | 32.x | Cross-platform desktop application framework |
| **Frontend** | React | 18.3.x | UI rendering with hooks |
| **Language** | TypeScript | 5.5.x | Type-safe development |
| **Build Tool** | Vite | 6.x | Fast development and production builds |
| **Bundler** | electron-vite | 2.x | Electron + Vite integration |
| **Styling** | Tailwind CSS | 3.4.x | Utility-first CSS framework |
| **UI Components** | shadcn/ui | latest | Accessible Radix-based components |
| **State** | Zustand | 5.x | Minimalist state management |
| **Animation** | Framer Motion | 11.x | Declarative animations |
| **Icons** | Lucide React | latest | Consistent icon system |
| **Package Manager** | pnpm | 9.x | Fast, disk-efficient package management |
| **Monorepo** | Turborepo | 2.x | Build orchestration |
| **Testing** | Vitest | 2.x | Unit testing |
| **E2E Testing** | Playwright | 1.x | End-to-end testing |

### Supporting Libraries

| Library | Version | Purpose |
|---------|---------|---------|
| `electron-store` | 10.x | Persistent key-value storage |
| `electron-log` | 5.x | Main process logging |
| `chokidar` | 3.x | File system watching |
| `node-pty` | 1.x | Terminal emulation (future) |
| `ws` | 8.x | WebSocket server for log streaming |
| `uuid` | 10.x | Unique ID generation |
| `zod` | 3.x | Runtime type validation |

---

## Project Structure

```
localhub/
├── apps/
│   └── desktop/                         # Electron desktop application
│       ├── src/
│       │   ├── main/                    # Main process (Node.js)
│       │   │   ├── index.ts             # Entry point
│       │   │   ├── app.ts               # App lifecycle
│       │   │   ├── window.ts            # Window management
│       │   │   ├── ipc/                 # IPC handlers
│       │   │   │   ├── index.ts         # IPC setup
│       │   │   │   ├── process.ts       # Process IPC handlers
│       │   │   │   ├── project.ts       # Project IPC handlers
│       │   │   │   ├── settings.ts      # Settings IPC handlers
│       │   │   │   └── channels.ts      # Channel definitions
│       │   │   ├── services/            # Business logic
│       │   │   │   ├── process-manager/
│       │   │   │   │   ├── index.ts
│       │   │   │   │   ├── spawn.ts
│       │   │   │   │   ├── monitor.ts
│       │   │   │   │   └── cleanup.ts
│       │   │   │   ├── framework-detector/
│       │   │   │   │   ├── index.ts
│       │   │   │   │   ├── detector.ts
│       │   │   │   │   └── rules.ts
│       │   │   │   ├── port-manager/
│       │   │   │   │   ├── index.ts
│       │   │   │   │   ├── scanner.ts
│       │   │   │   │   └── allocator.ts
│       │   │   │   ├── log-streamer/
│       │   │   │   │   ├── index.ts
│       │   │   │   │   ├── parser.ts
│       │   │   │   │   └── buffer.ts
│       │   │   │   ├── config-manager/
│       │   │   │   │   ├── index.ts
│       │   │   │   │   ├── store.ts
│       │   │   │   │   └── schema.ts
│       │   │   │   └── event-bus/
│       │   │   │       ├── index.ts
│       │   │   │       └── types.ts
│       │   │   └── utils/
│       │   │       ├── logger.ts
│       │   │       ├── path.ts
│       │   │       └── env.ts
│       │   ├── preload/                  # Preload scripts
│       │   │   ├── index.ts              # Context bridge
│       │   │   └── api.ts               # Exposed API types
│       │   └── renderer/                 # React frontend
│       │       ├── main.tsx             # React entry
│       │       ├── App.tsx              # Root component
│       │       ├── components/           # UI components
│       │       │   ├── layout/
│       │       │   │   ├── Sidebar.tsx
│       │       │   │   ├── MainContent.tsx
│       │       │   │   └── StatusBar.tsx
│       │       │   ├── projects/
│       │       │   │   ├── ProjectCard.tsx
│       │       │   │   ├── ProjectList.tsx
│       │       │   │   └── AddProject.tsx
│       │       │   ├── preview/
│       │       │   │   ├── PreviewPane.tsx
│       │       │   │   └── PreviewFrame.tsx
│       │       │   ├── terminal/
│       │       │   │   ├── Terminal.tsx
│       │       │   │   ├── LogEntry.tsx
│       │       │   │   └── LogFilter.tsx
│       │       │   └── ui/               # shadcn/ui components
│       │       │       ├── button.tsx
│       │       │       ├── input.tsx
│       │       │       ├── dialog.tsx
│       │       │       └── ...
│       │       ├── hooks/                # Custom hooks
│       │       │   ├── useProjects.ts
│       │       │   ├── useProcess.ts
│       │       │   ├── useLogs.ts
│       │       │   └── useSettings.ts
│       │       ├── stores/               # Zustand stores
│       │       │   ├── projectStore.ts
│       │       │   ├── processStore.ts
│       │       │   ├── uiStore.ts
│       │       │   └── settingsStore.ts
│       │       ├── types/                # TypeScript types
│       │       │   ├── project.ts
│       │       │   ├── process.ts
│       │       │   ├── framework.ts
│       │       │   └── api.ts
│       │       ├── lib/                   # Utilities
│       │       │   ├── api.ts            # IPC client wrapper
│       │       │   ├── utils.ts
│       │       │   └── cn.ts             # classname utility
│       │       └── styles/
│       │           └── globals.css        # Tailwind + custom CSS
│       ├── electron.vite.config.ts       # Vite config
│       ├── electron-builder.yml          # Build config
│       ├── package.json
│       └── tsconfig.json
├── docs/                                  # Documentation
├── packages/                              # Shared packages (future)
├── scripts/                              # Build/release scripts
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── tsconfig.base.json                     # Shared TS config
├── .eslintrc.js                          # ESLint config
├── .prettierrc                           # Prettier config
└── vitest.config.ts                      # Test config
```

---

## File Descriptions

### Main Process Files

#### `src/main/index.ts`
Main entry point. Initializes Electron app, creates window, and registers IPC handlers.

```typescript
// Key responsibilities:
- app.whenReady() initialization
- createMainWindow() call
- IPC handler registration
- Global error handlers
- App quit lifecycle
```

#### `src/main/window.ts`
Window creation and management.

```typescript
// Key responsibilities:
- BrowserWindow instance creation
- Window state persistence
- Minimize/maximize/close handlers
- Always-on-top option
- Window bounds configuration
```

#### `src/main/services/process-manager/`
Manages child processes for development servers.

| File | Purpose |
|------|---------|
| `index.ts` | Public API exports |
| `spawn.ts` | Process spawning with child_process |
| `monitor.ts` | Process health monitoring |
| `cleanup.ts` | Zombie process prevention |

#### `src/main/services/framework-detector/`
Auto-detects project framework from files.

| File | Purpose |
|------|---------|
| `index.ts` | Public API exports |
| `detector.ts` | Core detection logic |
| `rules.ts` | Framework detection rules |

#### `src/main/services/port-manager/`
Handles port allocation and conflict resolution.

| File | Purpose |
|------|---------|
| `index.ts` | Public API exports |
| `scanner.ts` | Port availability checking |
| `allocator.ts` | Port allocation strategy |

#### `src/main/services/log-streamer/`
Captures and processes process output.

| File | Purpose |
|------|---------|
| `index.ts` | Public API exports |
| `parser.ts` | Log parsing and classification |
| `buffer.ts` | Ring buffer implementation |

### Renderer Files

#### `src/renderer/components/`
React components organized by domain:

- **layout/**: App shell components (Sidebar, MainContent, StatusBar)
- **projects/**: Project management (ProjectCard, ProjectList, AddProject)
- **preview/**: Embedded browser preview
- **terminal/**: Log display and filtering
- **ui/**: shadcn/ui component wrappers

#### `src/renderer/stores/`
Zustand stores for state management:

```typescript
// projectStore.ts
interface ProjectStore {
    projects: Project[];
    addProject: (path: string) => Promise<Project>;
    removeProject: (id: string) => void;
    updateProject: (id: string, updates: Partial<Project>) => void;
}

// processStore.ts
interface ProcessStore {
    processes: Map<string, ProcessState>;
    startProcess: (projectId: string) => Promise<void>;
    stopProcess: (projectId: string) => Promise<void>;
}

// uiStore.ts
interface UIStore {
    selectedProjectId: string | null;
    sidebarCollapsed: boolean;
    focusModeEnabled: boolean;
}
```

---

## Code Standards

### TypeScript Guidelines

1. **Strict Mode**: All TypeScript projects use `strict: true`
2. **No `any`**: Use `unknown` and proper type guards
3. **Explicit Types**: Always declare return types for functions
4. **Interface over Type**: Prefer interfaces for object shapes
5. **Generic Constraints**: Use generics with proper constraints

```typescript
// ✅ Good
function processProject<T extends Project>(project: T): ProcessedProject<T> {
    return { ...project, processed: true };
}

// ❌ Bad
function processProject(project: any): any {
    return { ...project, processed: true };
}
```

### Naming Conventions

| Type | Convention | Example |
|------|------------|---------|
| Variables | camelCase | `projectPath`, `isRunning` |
| Functions | camelCase | `startProcess()`, `detectFramework()` |
| Classes | PascalCase | `ProcessManager`, `FrameworkDetector` |
| Interfaces | PascalCase | `Project`, `ProcessState` |
| Types | PascalCase | `LogLevel`, `FrameworkType` |
| Constants | UPPER_SNAKE | `DEFAULT_PORT`, `MAX_LOG_ENTRIES` |
| Files | kebab-case | `process-manager.ts`, `project-card.tsx` |
| Directories | kebab-case | `process-manager/`, `framework-detector/` |
| CSS Classes | kebab-case | `project-card`, `terminal-log` |

### Component Structure

```typescript
// components/Button.tsx
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'default' | 'destructive' | 'outline';
    size?: 'sm' | 'md' | 'lg';
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'default', size = 'md', ...props }, ref) => {
        return (
            <button
                ref={ref}
                className={cn(
                    'inline-flex items-center justify-center rounded-md font-medium',
                    'transition-colors focus-visible:outline-none focus-visible:ring-2',
                    'disabled:pointer-events-none disabled:opacity-50',
                    variantStyles[variant],
                    sizeStyles[size],
                    className
                )}
                {...props}
            />
        );
    }
);

Button.displayName = 'Button';
```

### Error Handling Pattern

```typescript
// Main process
async function safeOperation<T>(
    operation: () => Promise<T>,
    context: string
): Promise<Result<T, AppError>> {
    try {
        const result = await operation();
        return { success: true, data: result };
    } catch (error) {
        logger.error(`${context} failed`, error);
        return {
            success: false,
            error: createAppError({
                category: ErrorCategory.OPERATION_ERROR,
                message: error instanceof Error ? error.message : 'Unknown error',
                context,
            }),
        };
    }
}
```

### Async/Await Patterns

```typescript
// Always handle errors in async functions
async function startProject(projectId: string): Promise<void> {
    const project = await projectStore.getById(projectId);
    if (!project) {
        throw new Error(`Project not found: ${projectId}`);
    }

    const port = await portManager.allocate(project.preferredPort);
    const process = await processManager.spawn({
        command: project.command,
        cwd: project.path,
        env: { PORT: String(port) },
    });

    await projectStore.update(projectId, { port, status: 'running' });
    eventBus.emit('project:started', { projectId, port });
}
```

---

## TypeScript Configuration

### Base Configuration (`tsconfig.base.json`)

```json
{
    "$schema": "https://json-schema.org/draft-07/schema#",
    "compilerOptions": {
        "target": "ES2022",
        "lib": ["ES2022", "DOM", "DOM.Iterable"],
        "module": "ESNext",
        "moduleResolution": "bundler",
        "resolveJsonModule": true,
        "allowJs": true,
        "checkJs": false,
        "jsx": "react-jsx",
        "declaration": true,
        "declarationMap": true,
        "sourceMap": true,
        "outDir": "./dist",
        "rootDir": "./src",
        "composite": true,
        "removeComments": true,
        "noEmit": true,
        "importHelpers": true,
        "isolatedModules": true,
        "allowSyntheticDefaultImports": true,
        "esModuleInterop": true,
        "forceConsistentCasingInFileNames": true,
        "strict": true,
        "noUnusedLocals": true,
        "noUnusedParameters": true,
        "noImplicitReturns": true,
        "noFallthroughCasesInSwitch": true,
        "skipLibCheck": true
    },
    "exclude": ["node_modules", "dist", "build"]
}
```

### Main Process Configuration

```json
// apps/desktop/tsconfig.json
{
    "extends": "../../tsconfig.base.json",
    "compilerOptions": {
        "module": "ESNext",
        "moduleResolution": "bundler",
        "types": ["node"],
        "outDir": "../../dist/main"
    },
    "include": ["src/main/**/*", "src/preload/**/*"],
    "references": [
        { "path": "./tsconfig.node.json" }
    ]
}
```

### Renderer Configuration

```json
// Separate config for renderer
{
    "extends": "../../tsconfig.base.json",
    "compilerOptions": {
        "jsx": "react-jsx",
        "lib": ["ES2022", "DOM", "DOM.Iterable"],
        "types": ["vite/client"],
        "baseUrl": ".",
        "paths": {
            "@/*": ["src/renderer/*"]
        }
    },
    "include": ["src/renderer/**/*"],
    "exclude": ["src/main", "src/preload"]
}
```

---

## Build Configuration

### electron-vite Configuration

```typescript
// apps/desktop/electron.vite.config.ts
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
    main: {
        plugins: [externalizeDepsPlugin()],
        build: {
            rollupOptions: {
                input: {
                    index: resolve(__dirname, 'src/main/index.ts'),
                },
            },
        },
    },
    preload: {
        plugins: [externalizeDepsPlugin()],
        build: {
            rollupOptions: {
                input: {
                    index: resolve(__dirname, 'src/preload/index.ts'),
                },
            },
        },
    },
    renderer: {
        plugins: [react()],
        resolve: {
            alias: {
                '@': resolve(__dirname, 'src/renderer'),
            },
        },
        build: {
            rollupOptions: {
                input: {
                    index: resolve(__dirname, 'src/renderer/index.html'),
                },
            },
        },
    },
});
```

### electron-builder Configuration

```yaml
# apps/desktop/electron-builder.yml
appId: com.localhub.desktop
productName: LocalHub
copyright: Copyright © 2024 LocalHub Contributors

directories:
    output: release
    buildResources: build

files:
    - dist/**/*
    - "!node_modules/**/*"
    - node_modules/electron-store/**/*
    - node_modules/conf/**/*
    - node_modules/electron-log/**/*

extraMetadata:
    main: dist/main/index.js

win:
    target:
        - target: nsis
          arch:
              - x64
              - arm64
    artifactName: ${productName}-Setup-${version}.${ext}

nsis:
    oneClick: false
    perMachine: false
    allowToChangeInstallationDirectory: true
    deleteAppDataOnUninstall: false
    createDesktopShortcut: true
    createStartMenuShortcut: true

mac:
    target:
        - target: dmg
          arch:
              - universal
    category: public.app-category.developer-tools

linux:
    target:
        - AppImage
        - deb
    category: Development

publish:
    provider: github
    owner: localhub
    repo: localhub
```

---

## Performance Benchmarks

### Startup Performance

| Metric | Target | Measurement Method |
|--------|--------|---------------------|
| Cold Start (empty) | < 1.0s | App launch to interactive |
| Hot Reload | < 100ms | Dev server reload |
| Window Show | < 200ms | Window ready to display |
| First Paint | < 500ms | Initial render complete |

### Runtime Performance

| Metric | Target | Conditions |
|--------|--------|------------|
| Memory (idle) | < 150MB | No projects loaded |
| Memory (1 project running) | < 350MB | Single dev server active |
| Memory (5 projects loaded) | < 250MB | Projects loaded, not running |
| CPU (idle) | < 1% | No active operations |
| CPU (process spawn) | < 5% | During dev server start |
| Project Switch | < 500ms | Stop old + start new |

### Binary Size

| Platform | Target | Notes |
|----------|--------|-------|
| Windows x64 | < 120MB | NSIS installer |
| macOS Universal | < 130MB | DMG |
| Linux x64 | < 100MB | AppImage |

### Performance Measurement

```typescript
// Performance measurement utility
class PerformanceMonitor {
    private marks = new Map<string, number>();

    mark(name: string): void {
        this.marks.set(name, performance.now());
    }

    measure(name: string, startMark: string, endMark?: string): number {
        const start = this.marks.get(startMark);
        const end = endMark ? this.marks.get(endMark) : performance.now();
        const duration = end! - start;
        console.log(`${name}: ${duration.toFixed(2)}ms`);
        return duration;
    }

    getMemoryUsage(): NodeJS.MemoryUsage {
        return process.memoryUsage();
    }

    getHeapStatistics(): { used: number; total: number; limit: number } {
        const usage = v8.getHeapStatistics();
        return {
            used: usage.used_heap_size,
            total: usage.total_heap_size,
            limit: usage.heap_size_limit,
        };
    }
}
```

---

## Memory Optimization

### Strategy 1: Lazy Loading

```typescript
// Lazy load heavy components
const ProjectDetails = React.lazy(() => import('./ProjectDetails'));
const PreviewPane = React.lazy(() => import('./PreviewPane'));
const Terminal = React.lazy(() => import('./Terminal'));

// Usage with Suspense
<Suspense fallback={<LoadingSkeleton />}>
    <ProjectDetails projectId={id} />
</Suspense>
```

### Strategy 2: Virtual Scrolling

```typescript
// For project lists > 50 items
import { useVirtualizer } from '@tanstack/react-virtual';

function ProjectList({ projects }: { projects: Project[] }) {
    const parentRef = useRef<HTMLDivElement>(null);

    const virtualizer = useVirtualizer({
        count: projects.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 72, // Card height
        overscan: 5,
    });

    return (
        <div ref={parentRef} className="h-full overflow-auto">
            <div style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualRow) => (
                    <ProjectCard
                        key={projects[virtualRow.index].id}
                        project={projects[virtualRow.index]}
                        style={{
                            position: 'absolute',
                            top: virtualRow.start,
                            height: virtualRow.size,
                        }}
                    />
                ))}
            </div>
        </div>
    );
}
```

### Strategy 3: Log Buffer Limits

```typescript
// Ring buffer for logs
const MAX_LOG_ENTRIES = 10_000;
const MAX_LOG_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

class LogBuffer {
    private entries: LogEntry[] = [];
    private maxSize: number;

    constructor(maxSize: number = MAX_LOG_ENTRIES) {
        this.maxSize = maxSize;
    }

    push(entry: LogEntry): void {
        this.entries.push(entry);
        if (this.entries.length > this.maxSize) {
            this.entries.shift();
        }
    }

    pruneOldEntries(): void {
        const cutoff = Date.now() - MAX_LOG_AGE_MS;
        this.entries = this.entries.filter((e) => e.timestamp > cutoff);
    }

    clear(): void {
        this.entries = [];
    }
}
```

### Strategy 4: Process Memory Release

```typescript
// Proper cleanup on process stop
async function stopProcess(projectId: string): Promise<void> {
    const process = this.processes.get(projectId);
    if (!process) return;

    // Remove event listeners
    process.child.stdout?.removeAllListeners();
    process.child.stderr?.removeAllListeners();
    process.child.removeAllListeners('exit');

    // Destroy streams
    process.child.stdout?.destroy();
    process.child.stderr?.destroy();

    // Kill if still running
    if (!process.child.killed) {
        process.child.kill('SIGTERM');
        // Wait for graceful shutdown
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (!process.child.killed) {
            process.child.kill('SIGKILL');
        }
    }

    // Remove from map
    this.processes.delete(projectId);

    // Force garbage collection hint
    if (global.gc) global.gc();
}
```

---

## Process Lifecycle

### State Machine

```mermaid
stateDiagram-v2
    [*] --> STOPPED: initialize

    STOPPED --> STARTING: start()
    STARTING --> RUNNING: process started
    STARTING --> ERROR: spawn failed
    STARTING --> CRASHED: exited immediately

    RUNNING --> STOPPING: stop() / focus switch
    RUNNING --> CRASHED: unexpected exit
    RUNNING --> ERROR: unhandled error

    STOPPING --> STOPPED: process terminated
    STOPPING --> CRASHED: force kill needed

    CRASHED --> STARTING: restart()
    CRASHED --> STOPPED: give up

    ERROR --> STOPPED: handled
    ERROR --> STARTING: retry

    STOPPED --> [*]: project removed
```

### Process Events

```typescript
// Process lifecycle events
type ProcessLifecycleEvent =
    | { type: 'STARTING'; projectId: string; timestamp: number }
    | { type: 'STARTED'; projectId: string; pid: number; port: number; timestamp: number }
    | { type: 'STDOUT'; projectId: string; data: string; timestamp: number }
    | { type: 'STDERR'; projectId: string; data: string; timestamp: number }
    | { type: 'STOPPING'; projectId: string; timestamp: number }
    | { type: 'STOPPED'; projectId: string; exitCode: number | null; timestamp: number }
    | { type: 'CRASHED'; projectId: string; signal: string; timestamp: number }
    | { type: 'ERROR'; projectId: string; error: string; timestamp: number };
```

### Process Cleanup Sequence

```
1. Receive stop request
2. Set status = STOPPING
3. Emit 'STOPPING' event
4. Remove stdout/stderr listeners
5. Destroy streams
6. Send SIGTERM (Unix) or TerminateProcess (Windows)
7. Wait for exit (max 5 seconds)
8. If not exited, send SIGKILL
9. Update status = STOPPED
10. Remove from processes map
11. Release port reservation
12. Emit 'STOPPED' event
13. Hint GC for memory cleanup
```

---

## Error Handling

### Error Types

```typescript
// src/main/types/errors.ts

export enum ErrorCategory {
    // Process errors
    PROCESS_SPAWN_FAILED = 'PROCESS_SPAWN_FAILED',
    PROCESS_CRASHED = 'PROCESS_CRASHED',
    PROCESS_TIMEOUT = 'PROCESS_TIMEOUT',

    // Port errors
    PORT_OCCUPIED = 'PORT_OCCUPIED',
    PORT_RANGE_EXHAUSTED = 'PORT_RANGE_EXHAUSTED',

    // File errors
    PROJECT_NOT_FOUND = 'PROJECT_NOT_FOUND',
    CONFIG_READ_FAILED = 'CONFIG_READ_FAILED',

    // Detection errors
    FRAMEWORK_DETECTION_FAILED = 'FRAMEWORK_DETECTION_FAILED',

    // IPC errors
    IPC_HANDLER_ERROR = 'IPC_HANDLER_ERROR',
    IPC_TIMEOUT = 'IPC_TIMEOUT',
}

export interface AppError {
    id: string;
    category: ErrorCategory;
    message: string;
    details?: string;
    stack?: string;
    timestamp: number;
    recoverable: boolean;
    context?: Record<string, unknown>;
}

export class LocalHubError extends Error {
    constructor(
        public readonly category: ErrorCategory,
        message: string,
        public readonly details?: string,
        public readonly recoverable: boolean = true
    ) {
        super(message);
        this.name = 'LocalHubError';
        Error.captureStackTrace(this, this.constructor);
    }
}
```

### Error Recovery Matrix

| Error Type | Recovery Action | Max Retries | Backoff |
|------------|-----------------|-------------|---------|
| PROCESS_SPAWN_FAILED | Retry with fallback command | 2 | 500ms |
| PROCESS_CRASHED | Auto-restart if enabled | 3 | 2s exponential |
| PORT_OCCUPIED | Try next port | 5 | Linear scan |
| PROJECT_NOT_FOUND | Remove from list | 0 | - |
| FRAMEWORK_DETECTION_FAILED | Use defaults | 0 | - |

### Global Error Handlers

```typescript
// src/main/index.ts

// Uncaught exceptions
process.on('uncaughtException', (error: Error) => {
    logger.fatal('Uncaught exception', {
        message: error.message,
        stack: error.stack,
    });

    // Attempt graceful shutdown
    shutdown()
        .then(() => app.exit(1))
        .catch(() => app.exit(1));
});

// Unhandled promise rejections
process.on('unhandledRejection', (reason: unknown) => {
    logger.error('Unhandled rejection', { reason });

    if (reason instanceof Error) {
        logger.error('Stack trace', { stack: reason.stack });
    }
});

// IPC error handler wrapper
function ipcHandler<T>(
    handler: () => Promise<T>
): () => Promise<T> {
    return async () => {
        try {
            return await handler();
        } catch (error) {
            if (error instanceof LocalHubError) {
                logger.warn(`IPC handler error: ${error.message}`, {
                    category: error.category,
                    recoverable: error.recoverable,
                });
                throw error;
            }

            logger.error('Unexpected IPC handler error', { error });
            throw new LocalHubError(
                ErrorCategory.IPC_HANDLER_ERROR,
                'An unexpected error occurred',
                error instanceof Error ? error.message : String(error),
                false
            );
        }
    };
}
```

---

## Logging Architecture

### Log Levels

| Level | Usage | Color (Terminal) |
|-------|-------|------------------|
| DEBUG | Detailed debugging info | Gray |
| INFO | General information | White |
| WARN | Warning messages | Yellow |
| ERROR | Error messages | Red |
| FATAL | Critical failures | Magenta |

### Logger Configuration

```typescript
// src/main/utils/logger.ts
import log from 'electron-log';
import path from 'path';
import { app } from 'electron';

export function createLogger(name: string) {
    const logger = log.create({ name });

    // Configure file output
    logger.transports.file.resolvePathFn = () =>
        path.join(app.getPath('logs'), `${name}.log`);

    logger.transports.file.maxSize = 10 * 1024 * 1024; // 10MB
    logger.transports.file.format = '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}';

    // Configure console output
    logger.transports.console.format = '[{h}:{i}:{s}] [{level}] {text}';
    logger.transports.console.level = __DEV__ ? 'debug' : 'info';

    return logger;
}

// Global logger instances
export const logger = {
    main: createLogger('main'),
    process: createLogger('process'),
    framework: createLogger('framework'),
    port: createLogger('port'),
    ipc: createLogger('ipc'),
};
```

### Renderer Logging

```typescript
// src/renderer/lib/logger.ts
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogMessage {
    level: LogLevel;
    message: string;
    context?: Record<string, unknown>;
    timestamp: number;
}

class RendererLogger {
    private logs: LogMessage[] = [];
    private maxLogs = 1000;

    private log(level: LogLevel, message: string, context?: Record<string, unknown>) {
        const entry: LogMessage = {
            level,
            message,
            context,
            timestamp: Date.now(),
        };

        this.logs.push(entry);
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }

        // Forward to main process
        window.localhub?.logger?.log(level, message, context);

        // Console output in development
        if (__DEV__) {
            const fn = console[level] ?? console.log;
            fn(`[${level.toUpperCase()}] ${message}`, context ?? '');
        }
    }

    debug(message: string, context?: Record<string, unknown>) {
        this.log('debug', message, context);
    }

    info(message: string, context?: Record<string, unknown>) {
        this.log('info', message, context);
    }

    warn(message: string, context?: Record<string, unknown>) {
        this.log('warn', message, context);
    }

    error(message: string, context?: Record<string, unknown>) {
        this.log('error', message, context);
    }
}

export const logger = new RendererLogger();
```

---

## Testing Strategy

### Test Types

| Type | Tool | Coverage Target | Location |
|------|------|-----------------|----------|
| Unit | Vitest | 80%+ | `*.test.ts` |
| Integration | Vitest | 60%+ | `*.integration.test.ts` |
| E2E | Playwright | Critical paths | `e2e/*.spec.ts` |

### Unit Test Example

```typescript
// services/framework-detector/detector.test.ts
import { describe, it, expect, vi } from 'vitest';
import { FrameworkDetector } from './detector';
import fs from 'fs/promises';

vi.mock('fs/promises');

describe('FrameworkDetector', () => {
    const detector = new FrameworkDetector();

    describe('detectFramework', () => {
        it('should detect Next.js from next.config.js', async () => {
            vi.mocked(fs.access).mockResolvedValue(undefined);

            const result = await detector.detectFramework('/path/to/next-project');

            expect(result.framework).toBe('Next.js');
            expect(result.command).toBe('npm run dev');
            expect(result.defaultPort).toBe(3000);
        });

        it('should detect React + Vite from vite.config.ts', async () => {
            vi.mocked(fs.access)
                .mockRejectedValueOnce(new Error('not found')) // next.config.js not found
                .mockResolvedValueOnce(undefined); // vite.config.ts found

            const result = await detector.detectFramework('/path/to/vite-project');

            expect(result.framework).toBe('React + Vite');
            expect(result.defaultPort).toBe(5173);
        });

        it('should return Unknown for unrecognized projects', async () => {
            vi.mocked(fs.access).mockRejectedValue(new Error('not found'));

            const result = await detector.detectFramework('/path/to/unknown');

            expect(result.framework).toBe('Unknown');
            expect(result.command).toBe('npm start');
        });
    });
});
```

### Integration Test Example

```typescript
// services/process-manager/process.integration.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { ProcessManager } from './index';
import { FrameworkDetector } from '../framework-detector';
import { PortManager } from '../port-manager';

describe('ProcessManager Integration', () => {
    let processManager: ProcessManager;
    let frameworkDetector: FrameworkDetector;
    let portManager: PortManager;

    beforeAll(() => {
        frameworkDetector = new FrameworkDetector();
        portManager = new PortManager();
        processManager = new ProcessManager(frameworkDetector, portManager);
    });

    afterAll(async () => {
        await processManager.cleanupAll();
    });

    it('should start and stop a simple Node.js process', async () => {
        const result = await processManager.startProcess({
            projectPath: '/tmp/test-project',
            command: 'node --version',
        });

        expect(result.success).toBe(true);
        expect(result.pid).toBeDefined();

        await processManager.stopProcess(result.pid!);
        const status = processManager.getStatus(result.pid!);
        expect(status).toBe('STOPPED');
    });
});
```

### E2E Test Example

```typescript
// e2e/project-management.spec.ts
import { test, expect } from '@playwright/test';

test.describe('Project Management', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
    });

    test('should add a new project', async ({ page }) => {
        // Click add project button
        await page.getByRole('button', { name: 'Add Project' }).click();

        // Select folder (mocked in CI)
        const dialogPromise = page.waitForEvent('dialog');
        await page.evaluate(() => {
            // @ts-ignore - Test environment
            window.electronAPI = {
                ...window.electronAPI,
                projects: {
                    openDialog: async () => '/mock/path',
                },
            };
        });

        // Wait for project card to appear
        await expect(page.getByTestId('project-card')).toBeVisible();
    });

    test('should start and stop a project', async ({ page }) => {
        // Start project
        await page.getByRole('button', { name: 'Run' }).first().click();

        // Check status indicator
        await expect(page.locator('.status-running')).toBeVisible();

        // Stop project
        await page.getByRole('button', { name: 'Stop' }).first().click();

        // Check stopped status
        await expect(page.locator('.status-stopped')).toBeVisible();
    });
});
```

---

## Next Steps

- [Design System](../design/DESIGN_SYSTEM.md) - UI/UX specifications
- [API Reference](../api/API_REFERENCE.md) - IPC and plugin APIs
- [CONTRIBUTING.md](../../CONTRIBUTING.md) - Contribution guidelines
