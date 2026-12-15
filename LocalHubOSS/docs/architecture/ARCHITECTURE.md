# LocalHub Architecture

> **Comprehensive technical architecture documentation for LocalHub v1.0.0**

---

## Table of Contents

1. [Overview](#overview)
2. [High-Level Architecture](#high-level-architecture)
3. [Electron Architecture](#electron-architecture)
4. [Process Manager](#process-manager)
5. [Framework Detection Engine](#framework-detection-engine)
6. [Port Manager](#port-manager)
7. [Log Streamer](#log-streamer)
8. [State Management](#state-management)
9. [IPC Communication Layer](#ipc-communication-layer)
10. [Event Bus System](#event-bus-system)
11. [Data Flow Diagrams](#data-flow-diagrams)
12. [Error Handling Strategy](#error-handling-strategy)

---

## Overview

LocalHub follows a **layered architecture** pattern that separates concerns between the UI layer (renderer process) and the system layer (main process). This separation ensures maintainability, testability, and security.

### Design Principles

1. **Single Responsibility**: Each module has one clear purpose
2. **Dependency Inversion**: High-level modules don't depend on low-level modules
3. **Interface Segregation**: Small, focused interfaces
4. **Zero Configuration**: Sensible defaults, no mandatory setup

### Technology Boundaries

```
┌─────────────────────────────────────────────────────────────┐
│                      LOCALHUB STACK                        │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  PRESENTATION LAYER          │  SYSTEM LAYER                │
│  ───────────────────        │  ───────────────             │
│  React 18.x                  │  Node.js 22.x                 │
│  Tailwind CSS 3.4            │  Electron 32.x                │
│  Zustand 5.x                 │  child_process API            │
│  Framer Motion 11.x         │  net.Server (ports)           │
│                             │                              │
│  Location: renderer/         │  Location: main/              │
│  Access: Browser Window      │  Access: Main Process         │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## High-Level Architecture

### System Context

```mermaid
graph TB
    subgraph External["External Systems"]
        OS[Operating System]
        FS[File System]
        Browser[Default Browser]
        Network[Network Ports]
    end

    subgraph LocalHub["LocalHub Application"]
        subgraph UI["Renderer Process"]
            React[React Application]
            Store[Zustand Store]
            Components[UI Components]
        end

        subgraph Bridge["IPC Bridge"]
            Preload[Preload Script]
            ContextBridge[contextBridge API]
        end

        subgraph Core["Main Process"]
            IPC[IPC Handlers]
            ProcessMgr[Process Manager]
            PortMgr[Port Manager]
            FrameworkDet[Framework Detector]
            LogStream[Log Streamer]
            ConfigMgr[Config Manager]
        end
    end

    React --> Store
    Store --> Preload
    Preload --> ContextBridge
    ContextBridge --> IPC
    IPC --> ProcessMgr
    IPC --> PortMgr
    IPC --> FrameworkDet
    IPC --> LogStream
    ProcessMgr --> OS
    PortMgr --> Network
    FrameworkDet --> FS
    LogStream --> ProcessMgr
    ConfigMgr --> FS
    Components --> Browser
```

### Component Relationship

```mermaid
graph LR
    subgraph Entry["Entry Points"]
        MainEntry[main/index.ts]
        PreloadEntry[preload/index.ts]
        RendererEntry[renderer/main.tsx]
    end

    subgraph Services["Core Services"]
        PM[Process Manager]
        FD[Framework Detector]
        PL[Port Manager]
        LS[Log Streamer]
        CM[Config Manager]
    end

    subgraph Handlers["IPC Handlers"]
        PH[Process Handlers]
        FH[Framework Handlers]
        LH[Log Handlers]
        SH[Settings Handlers]
    end

    MainEntry --> Services
    Services --> Handlers
    Handlers --> PreloadEntry
    PreloadEntry --> RendererEntry
```

---

## Electron Architecture

### Process Model

Electron uses a **multi-process architecture** with one main process and multiple renderer processes.

```mermaid
graph TB
    subgraph MainProcess["Main Process (Node.js)"]
        App[app lifecycle]
        BrowserWin[BrowserWindow Manager]
        IPCMain[ipcMain handlers]
        NativeMenu[Native Menu]
        Tray[System Tray]
        GlobalExc[Global Exception Handler]
    end

    subgraph RendererProcess["Renderer Process (Chromium)"]
        subgraph RendererApp["React Application"]
            Components[React Components]
            Hooks[Custom Hooks]
            Store[Zustand Store]
            Router[React Router]
        end
        WebContent[webContents]
    end

    subgraph Preload["Preload Script (Sandboxed)"]
        ContextBridge[contextBridge.exposeInMainWorld]
        SafeAPI[Exposed Safe API]
    end

    MainProcess <== IPC ==> Preload
    Preload <== contextBridge ==> RendererApp
    RendererApp --> WebContent
```

### Main Process Responsibilities

| Responsibility | Description |
|----------------|-------------|
| **Window Management** | Create, show, hide, close BrowserWindow instances |
| **Lifecycle Events** | Handle app ready, window all closed, quit |
| **IPC Routing** | Receive and route IPC messages from renderers |
| **System Integration** | Native menus, system tray, dialogs |
| **Process Spawning** | Create child processes for dev servers |
| **Port Binding** | Monitor and manage network ports |
| **File Operations** | Read/write project configurations |

### Renderer Process Responsibilities

| Responsibility | Description |
|----------------|-------------|
| **UI Rendering** | React component tree and virtual DOM |
| **User Interaction** | Click handlers, form inputs, drag-drop |
| **State Management** | Zustand store for UI state |
| **IPC Client** | Send/receive messages via preload bridge |
| **Preview Display** | iframe-based embedded browser preview |

### Security Boundaries

```
┌─────────────────────────────────────────────────────────────┐
│                    SECURITY MODEL                           │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│   ┌─────────────────────────────────────────────────────┐   │
│   │              Renderer Process                       │   │
│   │  ┌─────────────────────────────────────────────┐   │   │
│   │  │           React Application                  │   │   │
│   │  │  - DOM manipulation                          │   │   │
│   │  │  - User events                               │   │   │
│   │  │  - State management                          │   │   │
│   │  └─────────────────────────────────────────────┘   │   │
│   │                        │                             │   │
│   │                        ▼                             │   │
│   │  ┌─────────────────────────────────────────────┐   │   │
│   │  │        contextBridge.exposeInMainWorld       │   │   │
│   │  │         (Limited API Surface)               │   │   │
│   │  │  - localhub.projects.list()                  │   │   │
│   │  │  - localhub.process.start(id)                │   │   │
│   │  │  - localhub.process.stop(id)                 │   │   │
│   │  │  - localhub.on(event, callback)              │   │   │
│   │  └─────────────────────────────────────────────┘   │   │
│   └─────────────────────────────────────────────────────┘   │
│                           │                                 │
│                           ▼                                 │
│   ┌─────────────────────────────────────────────────────┐   │
│   │                   Preload Script                    │   │
│   │  - Runs in isolated context                         │   │
│   │  - No Node.js access                                │   │
│   │  - Whitelist-only IPC channels                      │   │
│   └─────────────────────────────────────────────────────┘   │
│                           │                                 │
│                           ▼                                 │
│   ┌─────────────────────────────────────────────────────┐   │
│   │                  Main Process                       │   │
│   │  ┌─────────────────────────────────────────────┐   │   │
│   │  │           Full Node.js Environment           │   │   │
│   │  │  - child_process spawn/kill                  │   │   │
│   │  │  - fs read/write                            │   │   │
│   │  │  - net port binding                         │   │   │
│   │  │  - os system info                           │   │   │
│   │  └─────────────────────────────────────────────┘   │   │
│   └─────────────────────────────────────────────────────┘   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## Process Manager

The Process Manager is the core service responsible for spawning, monitoring, and terminating development server processes.

### Architecture

```mermaid
classDiagram
    class ProcessManager {
        +Map~string, ManagedProcess~ processes
        +Map~string, ProcessConfig~ configs
        +start(projectId): Promise~ProcessResult~
        +stop(projectId): Promise~void~
        +restart(projectId): Promise~ProcessResult~
        +killAll(): Promise~void~
        +getStatus(projectId): ProcessStatus
        +onOutput(projectId, callback): void
    }

    class ManagedProcess {
        +string id
        +ChildProcess child
        +ProcessStatus status
        +Buffer outputBuffer
        +number port
        +Date startTime
        +start(): void
        +stop(): void
        +appendOutput(data): void
    }

    class ProcessConfig {
        +string projectPath
        +string framework
        +string command
        +string workingDir
        +Record~string, string~ env
    }

    class ProcessStatus {
        <<enumeration>>
        STOPPED
        STARTING
        RUNNING
        STOPPING
        ERROR
        CRASHED
    }

    ProcessManager "1" --> "*" ManagedProcess : manages
    ProcessManager "1" --> "*" ProcessConfig : stores
    ManagedProcess "1" --> "1" ProcessStatus : has
```

### Lifecycle States

```mermaid
stateDiagram-v2
    [*] --> STOPPED: Initial State
    STOPPED --> STARTING: start()
    STARTING --> RUNNING: Process spawned successfully
    STARTING --> ERROR: Spawn failed
    RUNNING --> STOPPING: stop() called
    RUNNING --> CRASHED: Process exit unexpectedly
    STOPPING --> STOPPED: Process terminated
    CRASHED --> STARTING: restart()
    ERROR --> STOPPED: Error handled
    STOPPED --> [*]: Project removed
```

### Process Spawning Algorithm

```
START PROCESS(projectPath, command):
    1. Validate projectPath exists
    2. Create ProcessConfig from framework detection
    3. Check port availability
    4. Reserve port if needed
    5. SPAWN child process:
       - shell: true (Windows) / false (Unix)
       - command: npm/yarn/pnpm + args
       - cwd: projectPath
       - env: { ...process.env, PORT: assignedPort }
    6. Attach stdout listener
    7. Attach stderr listener
    8. Attach exit listener
    9. Set status = RUNNING
    10. Return { success: true, port: assignedPort }
```

### Zombie Process Prevention

LocalHub implements multiple strategies to prevent zombie processes:

1. **PID Tracking**: Store process IDs and verify on status checks
2. **Exit Listener**: Always attach `exit` and `close` events
3. **Force Kill Option**: Use `process.kill()` with SIGTERM, then SIGKILL
4. **Cleanup on Exit**: Register cleanup handlers for app quit
5. **Orphan Detection**: Periodic scan for orphaned child processes

```typescript
// Zombie prevention implementation
class ProcessCleanup {
    private runningProcesses = new Map<number, string>();

    async spawn(config: ProcessConfig): Promise<ChildProcess> {
        const child = spawn(config.command, config.args, {
            cwd: config.workingDir,
            shell: process.platform === 'win32',
            detached: false, // Important: prevents orphaning
            stdio: ['pipe', 'pipe', 'pipe']
        });

        this.runningProcesses.set(child.pid!, config.id);

        // Ensure cleanup on unexpected exit
        child.on('exit', (code, signal) => {
            this.runningProcesses.delete(child.pid!);
            if (code !== 0 && signal !== 'SIGTERM') {
                this.handleCrash(config.id, code, signal);
            }
        });

        return child;
    }

    async cleanupAll(): Promise<void> {
        for (const [pid, id] of this.runningProcesses) {
            await this.forceKill(pid);
        }
        this.runningProcesses.clear();
    }
}
```

### Resource Monitoring

```typescript
interface ProcessMetrics {
    pid: number;
    cpu: number;           // CPU usage percentage
    memory: number;         // RSS in bytes
    uptime: number;         // Seconds running
    port: number;           // Assigned port
    status: ProcessStatus;
}

class ProcessMonitor {
    getMetrics(pid: number): ProcessMetrics {
        // Platform-specific implementation
        // Windows: tasklist + wmic
        // Unix: /proc/[pid]/stat
    }
}
```

---

## Framework Detection Engine

The Framework Detector automatically identifies the project type by scanning configuration files.

### Detection Strategy

```mermaid
flowchart TD
    Start[Scan project directory] --> ReadPackage{package.json exists?}
    ReadPackage -->|Yes| HasNext{Has next.config.js?}
    ReadPackage -->|No| ReadOther[Read other config files]
    HasNext -->|Yes| Framework[Next.js]
    HasNext -->|No| HasReact{Has react in deps?}
    HasReact -->|Yes| CheckVite{Has vite.config?}
    HasReact -->|No| CheckNode[Generic Node.js]
    CheckVite -->|Yes| Framework2[React + Vite]
    CheckVite -->|No| Framework3[React + CRA/Webpack]
    ReadOther --> HasVue{Has vue.config.js?}
    ReadOther --> HasFlutter{Has pubspec.yaml?}
    HasVue -->|Yes| Framework4[Vue.js]
    HasFlutter -->|Yes| Framework5[Flutter Web]
    HasVue -->|No| HasSvelte{Has svelte.config.js?}
    HasSvelte -->|Yes| Framework6[Svelte]
    HasSvelte -->|No| Unknown[Unknown - Generic]
```

### Detection Rules

```typescript
interface FrameworkRule {
    name: string;
    patterns: FilePattern[];
    detectionFile: string;
    keywords: string[];
    command: string;
    defaultPort: number;
}

const FRAMEWORK_RULES: FrameworkRule[] = [
    {
        name: 'Next.js',
        patterns: ['next.config.js', 'next.config.mjs', 'next.config.ts'],
        detectionFile: 'package.json',
        keywords: ['next'],
        command: 'npm run dev',
        defaultPort: 3000
    },
    {
        name: 'React + Vite',
        patterns: ['vite.config.ts', 'vite.config.js', 'vite.config.mjs'],
        detectionFile: 'package.json',
        keywords: ['react', 'vite'],
        command: 'npm run dev',
        defaultPort: 5173
    },
    {
        name: 'React (CRA)',
        patterns: ['package.json'],
        detectionFile: 'package.json',
        keywords: ['react-scripts'],
        command: 'npm start',
        defaultPort: 3000
    },
    {
        name: 'Vue.js',
        patterns: ['vue.config.js'],
        detectionFile: 'package.json',
        keywords: ['@vue/cli-service'],
        command: 'npm run serve',
        defaultPort: 8080
    },
    {
        name: 'Flutter Web',
        patterns: ['pubspec.yaml'],
        detectionFile: 'pubspec.yaml',
        keywords: ['flutter'],
        command: 'flutter run -d chrome',
        defaultPort: 8080
    },
    {
        name: 'Node.js (Express/Fastify)',
        patterns: ['package.json'],
        detectionFile: 'package.json',
        keywords: ['express', 'fastify', 'koa', 'hapi'],
        command: 'npm start',
        defaultPort: 3000
    }
];
```

### Detection Algorithm

```typescript
async function detectFramework(projectPath: string): Promise<FrameworkDetection> {
    const packageJsonPath = path.join(projectPath, 'package.json');
    const packageExists = await fileExists(packageJsonPath);

    if (packageExists) {
        const packageJson = await readJsonFile(packageJsonPath);
        const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };

        // Check for Next.js first (most specific)
        if (await fileExists(path.join(projectPath, 'next.config.js'))) {
            return createDetection('Next.js', 'npm run dev', 3000, packageJson);
        }

        // Check for Vite
        if (await fileExists(path.join(projectPath, 'vite.config.ts')) ||
            await fileExists(path.join(projectPath, 'vite.config.js'))) {
            return createDetection('React + Vite', 'npm run dev', 5173, packageJson);
        }

        // Check for Vue
        if (await fileExists(path.join(projectPath, 'vue.config.js'))) {
            return createDetection('Vue.js', 'npm run serve', 8080, packageJson);
        }

        // Check for React
        if (deps.react) {
            return createDetection('React', 'npm start', 3000, packageJson);
        }

        // Check for Express/Fastify
        if (deps.express || deps.fastify || deps.koa) {
            return createDetection('Node.js', 'npm start', 3000, packageJson);
        }
    }

    // Check for Flutter
    if (await fileExists(path.join(projectPath, 'pubspec.yaml'))) {
        return createDetection('Flutter Web', 'flutter run -d chrome', 8080, null);
    }

    // Unknown - fallback
    return createDetection('Unknown', 'npm start', 3000, null);
}
```

---

## Port Manager

The Port Manager handles port allocation, conflict detection, and resolution.

### Port Management Strategy

```mermaid
sequenceDiagram
    participant PM as Port Manager
    participant Net as Network Stack
    participant App as Application

    App->>PM: requestPort(preferred: 3000)
    PM->>Net: checkPort(3000)
    Net-->>PM: occupied
    PM->>Net: checkPort(3001)
    Net-->>PM: occupied
    PM->>Net: checkPort(3002)
    Net-->>PM: free
    PM->>PM: reservePort(3002)
    PM-->>App: port: 3002

    Note over PM: Port 3002 reserved for this session
```

### Port Detection from Output

Development servers output their port in various formats. LocalHub parses these:

```typescript
const PORT_PATTERNS = [
    // Next.js: "Ready on http://localhost:3000"
    /(?:localhost|127\.0\.0\.1):(\d{4,5})/gi,
    // Vite: "LOCAL > http://localhost:5173"
    /http:\/\/localhost:(\d{4,5})/gi,
    // Webpack: "Listenting on port 3000"
    /(?:port|listening on)[:\s]+(\d{4,5})/gi,
    // Express: "Server running on port: 3000"
    /(?:server running on|app listening)[:\s]*(\d{4,5})/gi,
];

function extractPort(output: string): number | null {
    for (const pattern of PORT_PATTERNS) {
        const match = pattern.exec(output);
        if (match) {
            return parseInt(match[1], 10);
        }
    }
    return null;
}
```

### Port Range Configuration

```typescript
interface PortConfig {
    min: number;   // Default: 3000
    max: number;    // Default: 9999
    reserved: number[];  // User-reserved ports
}

const DEFAULT_PORT_CONFIG: PortConfig = {
    min: 3000,
    max: 9999,
    reserved: [5432, 6379, 27017]  // Common database ports
};

class PortManager {
    private reservedPorts = new Set<number>();
    private portConfigs: Map<string, number> = new Map(); // projectId -> preferred port

    async findAvailablePort(preferred: number, config: PortConfig): Promise<number> {
        // 1. Check if preferred port is available
        if (await this.isPortAvailable(preferred)) {
            return preferred;
        }

        // 2. Check user's remembered port for this project
        const remembered = this.portConfigs.get(this.currentProjectId);
        if (remembered && await this.isPortAvailable(remembered)) {
            return remembered;
        }

        // 3. Scan range for first available
        for (let port = config.min; port <= config.max; port++) {
            if (config.reserved.includes(port)) continue;
            if (this.reservedPorts.has(port)) continue;
            if (await this.isPortAvailable(port)) {
                return port;
            }
        }

        // 4. No ports available - throw error
        throw new Error('No available ports in range');
    }

    async isPortAvailable(port: number): Promise<boolean> {
        return new Promise((resolve) => {
            const server = net.createServer();
            server.once('error', () => resolve(false));
            server.once('listening', () => {
                server.close();
                resolve(true);
            });
            server.listen(port, '127.0.0.1');
        });
    }
}
```

---

## Log Streamer

The Log Streamer captures, processes, and streams process output to the renderer.

### Architecture

```mermaid
graph LR
    subgraph Producer["Process Output"]
        stdout[stdout stream]
        stderr[stderr stream]
    end

    subgraph Processor["Log Processor"]
        Parser[Log Parser]
        Colorizer[ANSI Colorizer]
        Filter[Log Filter]
        Buffer[Ring Buffer]
    end

    subgraph Consumer["Renderer"]
        WebSocket[WebSocket Server]
        IPC[IPC Channel]
        UI[React State]
    end

    stdout --> Parser
    stderr --> Parser
    Parser --> Colorizer
    Colorizer --> Filter
    Filter --> Buffer
    Buffer --> WebSocket
    Buffer --> IPC
```

### Log Entry Structure

```typescript
interface LogEntry {
    id: string;              // Unique identifier (UUID)
    timestamp: number;       // Unix timestamp ms
    projectId: string;       // Associated project
    level: LogLevel;          // INFO, WARN, ERROR, DEBUG
    source: 'stdout' | 'stderr' | 'system';
    content: string;         // Raw content
    parsed: ParsedLog | null; // Structured data if parseable
    color?: string;          // ANSI color code
}

type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'system';

interface ParsedLog {
    type: 'url' | 'error' | 'warning' | 'build' | 'compilation';
    data: Record<string, unknown>;
}
```

### Ring Buffer Implementation

To prevent memory issues with long-running processes, logs are stored in a fixed-size ring buffer:

```typescript
class LogBuffer<T> {
    private buffer: T[];
    private head = 0;
    private size = 0;

    constructor(private capacity: number = 10000) {
        this.buffer = new Array(capacity);
    }

    push(item: T): void {
        this.buffer[this.head] = item;
        this.head = (this.head + 1) % this.capacity;
        if (this.size < this.capacity) {
            this.size++;
        }
    }

    toArray(): T[] {
        if (this.size < this.capacity) {
            return this.buffer.slice(0, this.size);
        }
        return [
            ...this.buffer.slice(this.head),
            ...this.buffer.slice(0, this.head)
        ];
    }

    clear(): void {
        this.head = 0;
        this.size = 0;
    }
}
```

---

## State Management

LocalHub uses **Zustand** for lightweight, React-optimized state management.

### Store Architecture

```mermaid
graph TB
    subgraph Stores["Zustand Stores"]
        ProjectStore["projectStore"]
        ProcessStore["processStore"]
        UIStore["uiStore"]
        SettingsStore["settingsStore"]
    end

    subgraph Models["Data Models"]
        Project["Project"]
        Process["Process"]
        UIState["UIState"]
        Settings["Settings"]
    end

    ProjectStore --> Project
    ProcessStore --> Process
    UIStore --> UIState
    SettingsStore --> Settings
```

### Project Store

```typescript
interface Project {
    id: string;
    name: string;
    path: string;
    framework: Framework;
    command: string;
    preferredPort: number;
    lastOpened: Date;
    isFavorite: boolean;
    createdAt: Date;
}

interface ProjectStore {
    // State
    projects: Project[];
    selectedProjectId: string | null;
    searchQuery: string;
    filterFramework: Framework | null;
    filterStatus: 'all' | 'running' | 'stopped';

    // Computed
    filteredProjects: Project[];
    selectedProject: Project | null;

    // Actions
    addProject: (path: string) => Promise<Project>;
    removeProject: (id: string) => void;
    selectProject: (id: string) => void;
    updateProject: (id: string, updates: Partial<Project>) => void;
    setSearchQuery: (query: string) => void;
    setFilter: (filter: Partial<Filter>) => void;
}
```

### Process Store

```typescript
interface ProcessState {
    id: string;
    projectId: string;
    status: ProcessStatus;
    pid: number | null;
    port: number | null;
    url: string | null;
    startTime: Date | null;
    exitCode: number | null;
    logs: LogEntry[];
}

interface ProcessStore {
    // State
    processes: Map<string, ProcessState>;
    focusModeEnabled: boolean;
    autoStopEnabled: boolean;

    // Actions
    startProcess: (projectId: string) => Promise<void>;
    stopProcess: (projectId: string) => Promise<void>;
    restartProcess: (projectId: string) => Promise<void>;
    appendLog: (projectId: string, entry: LogEntry) => void;
    clearLogs: (projectId: string) => void;
    toggleFocusMode: () => void;
    toggleAutoStop: () => void;

    // Computed
    runningProjects: string[];
    getProcessByProjectId: (projectId: string) => ProcessState | undefined;
}
```

### Store Persistence

Settings and project list persist to disk using electron-store:

```typescript
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { electronStoreStorage } from './electron-storage';

export const useSettingsStore = create(
    persist(
        (set, get) => ({
            theme: 'dark',
            focusMode: true,
            autoStop: true,
            defaultBrowser: 'system',
            portRange: { min: 3000, max: 9999 },

            setTheme: (theme) => set({ theme }),
            toggleFocusMode: () => set((state) => ({ focusMode: !state.focusMode })),
            toggleAutoStop: () => set((state) => ({ autoStop: !state.autoStop })),
        }),
        {
            name: 'localhub-settings',
            storage: createJSONStorage(() => electronStoreStorage),
        }
    )
);
```

---

## IPC Communication Layer

The IPC layer bridges the renderer and main processes securely.

### Channel Architecture

```mermaid
sequenceDiagram
    participant R as Renderer (React)
    participant P as Preload (Bridge)
    participant M as Main (Node.js)

    Note over R,M: Renderer requests process start
    R->>P: localhub.process.start(projectId)
    P->>M: ipcRenderer.invoke('process:start', projectId)
    M->>M: ProcessManager.start()
    M-->>P: { success, port, pid }
    P-->>R: Promise resolves

    Note over R,M: Main pushes log updates
    M->>M: Process emits log
    M->>P: webContents.send('process:log', logEntry)
    P->>R: localhub.on('process:log', callback)
```

### IPC Channel Registry

```typescript
// src/main/ipc/channels.ts
export const IPC_CHANNELS = {
    // Process Management
    'process:start': { direction: 'invoke', description: 'Start a project process' },
    'process:stop': { direction: 'invoke', description: 'Stop a project process' },
    'process:restart': { direction: 'invoke', description: 'Restart a project process' },
    'process:status': { direction: 'invoke', description: 'Get process status' },
    'process:list': { direction: 'invoke', description: 'List all running processes' },

    // Project Management
    'project:add': { direction: 'invoke', description: 'Add a new project' },
    'project:remove': { direction: 'invoke', description: 'Remove a project' },
    'project:list': { direction: 'invoke', description: 'List all projects' },
    'project:detect': { direction: 'invoke', description: 'Detect framework' },
    'project:open-dialog': { direction: 'invoke', description: 'Open folder dialog' },

    // Port Management
    'port:check': { direction: 'invoke', description: 'Check port availability' },
    'port:find': { direction: 'invoke', description: 'Find available port' },

    // Settings
    'settings:get': { direction: 'invoke', description: 'Get settings' },
    'settings:set': { direction: 'invoke', description: 'Update settings' },

    // Events (Main → Renderer)
    'process:started': { direction: 'send', description: 'Process started event' },
    'process:stopped': { direction: 'send', description: 'Process stopped event' },
    'process:log': { direction: 'send', description: 'Log entry streamed' },
    'process:error': { direction: 'send', description: 'Process error occurred' },
    'port:conflict': { direction: 'send', description: 'Port conflict detected' },
} as const;

type ChannelName = keyof typeof IPC_CHANNELS;
```

### Preload API Exposure

```typescript
// src/preload/index.ts
import { contextBridge, ipcRenderer } from 'electron';

const api = {
    // Process operations
    process: {
        start: (projectId: string) => ipcRenderer.invoke('process:start', projectId),
        stop: (projectId: string) => ipcRenderer.invoke('process:stop', projectId),
        restart: (projectId: string) => ipcRenderer.invoke('process:restart', projectId),
        getStatus: (projectId: string) => ipcRenderer.invoke('process:status', projectId),
        list: () => ipcRenderer.invoke('process:list'),
    },

    // Project operations
    projects: {
        add: (path: string) => ipcRenderer.invoke('project:add', path),
        remove: (id: string) => ipcRenderer.invoke('project:remove', id),
        list: () => ipcRenderer.invoke('project:list'),
        detect: (path: string) => ipcRenderer.invoke('project:detect', path),
        openDialog: () => ipcRenderer.invoke('project:open-dialog'),
    },

    // Event subscriptions
    on: (channel: string, callback: (...args: unknown[]) => void) => {
        const validChannels = [
            'process:started', 'process:stopped', 'process:log',
            'process:error', 'port:conflict'
        ];
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (_, ...args) => callback(...args));
        }
    },

    off: (channel: string, callback: (...args: unknown[]) => void) => {
        ipcRenderer.removeListener(channel, callback);
    },

    // Settings
    settings: {
        get: () => ipcRenderer.invoke('settings:get'),
        set: (settings: Partial<Settings>) => ipcRenderer.invoke('settings:set', settings),
    },
};

contextBridge.exposeInMainWorld('localhub', api);

// Type declaration for renderer
export type LocalHubAPI = typeof api;
```

---

## Event Bus System

The Event Bus provides a centralized pub/sub system for decoupled communication.

### Event Flow

```mermaid
flowchart LR
    subgraph Publishers
        PM[Process Manager]
        FD[Framework Detector]
        PL[Port Manager]
        CM[Config Manager]
    end

    subgraph EventBus["Event Bus"]
        Bus[Central Bus]
        Registry[Event Registry]
    end

    subgraph Subscribers
        UI[React Components]
        Logger[Logger Service]
        Analytics[Analytics Service]
    end

    PM --> Bus
    FD --> Bus
    PL --> Bus
    CM --> Bus
    Bus --> Registry
    Registry --> UI
    Registry --> Logger
    Registry --> Analytics
```

### Event Types

```typescript
// Core application events
type AppEvent =
    | ProcessStartedEvent
    | ProcessStoppedEvent
    | ProcessErrorEvent
    | LogReceivedEvent
    | PortAllocatedEvent
    | PortConflictEvent
    | ProjectAddedEvent
    | ProjectRemovedEvent
    | SettingsChangedEvent;

interface ProcessStartedEvent {
    type: 'PROCESS_STARTED';
    payload: {
        projectId: string;
        pid: number;
        port: number;
        url: string;
        timestamp: number;
    };
}

interface ProcessStoppedEvent {
    type: 'PROCESS_STOPPED';
    payload: {
        projectId: string;
        exitCode: number | null;
        reason: 'manual' | 'auto' | 'crash';
        timestamp: number;
    };
}

interface ProcessErrorEvent {
    type: 'PROCESS_ERROR';
    payload: {
        projectId: string;
        error: string;
        timestamp: number;
    };
}

interface LogReceivedEvent {
    type: 'LOG_RECEIVED';
    payload: {
        projectId: string;
        entry: LogEntry;
    };
}

interface PortConflictEvent {
    type: 'PORT_CONFLICT';
    payload: {
        projectId: string;
        requestedPort: number;
        conflictingPort: number;
        resolution: 'switched' | 'failed';
        newPort?: number;
    };
}
```

### Event Bus Implementation

```typescript
type EventCallback<T = unknown> = (event: T) => void;

class EventBus {
    private listeners = new Map<string, Set<EventCallback>>();

    on<T>(event: string, callback: EventCallback<T>): () => void {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, new Set());
        }
        this.listeners.get(event)!.add(callback as EventCallback);

        // Return unsubscribe function
        return () => this.off(event, callback);
    }

    off<T>(event: string, callback: EventCallback<T>): void {
        this.listeners.get(event)?.delete(callback as EventCallback);
    }

    emit<T>(event: string, data: T): void {
        this.listeners.get(event)?.forEach((callback) => {
            try {
                callback(data);
            } catch (error) {
                console.error(`Event handler error for ${event}:`, error);
            }
        });
    }

    once<T>(event: string, callback: EventCallback<T>): Promise<T> {
        return new Promise((resolve) => {
            const unsubscribe = this.on<T>(event, (data) => {
                unsubscribe();
                resolve(data);
            });
        });
    }

    clear(): void {
        this.listeners.clear();
    }
}

// Global singleton
export const eventBus = new EventBus();
```

---

## Data Flow Diagrams

### Project Launch Flow

```mermaid
sequenceDiagram
    participant User
    participant UI as React UI
    participant PM as Process Manager
    participant FD as Framework Detector
    participant PL as Port Manager
    participant LS as Log Streamer
    participant EB as Event Bus

    User->>UI: Click "Run" on Project Card
    UI->>PM: startProcess(projectId)
    PM->>FD: detectFramework(projectPath)
    FD-->>PM: { framework, command, port }
    PM->>PL: findAvailablePort(preferredPort)
    PL-->>PM: allocatedPort
    PM->>PM: spawn child process
    PM->>LS: attach to stdout/stderr
    LS-->>EB: LOG_RECEIVED events
    EB-->>UI: Update log display
    PM-->>UI: { success, port, url }
    UI->>UI: Update project status
    User->>UI: View embedded preview
```

### Focus Mode Switch Flow

```mermaid
sequenceDiagram
    participant User
    participant UI as React UI
    participant PS as Process Store
    participant PM as Process Manager
    participant App as Other Apps

    Note over User,App: Current State: Project A Running
    User->>UI: Click "Run" on Project B
    UI->>PS: startProcess(ProjectB)
    PS->>PS: Is Focus Mode enabled?
    PS->>PM: stopProcess(ProjectA)
    PM->>PM: Send SIGTERM to Project A
    PM-->>PS: Project A stopped
    PS->>PM: startProcess(ProjectB)
    PM->>PM: Spawn Project B
    PM-->>PS: Project B running
    PS-->>UI: Update UI
    Note over User,App: New State: Project B Running
```

---

## Error Handling Strategy

### Error Categories

```typescript
enum ErrorCategory {
    PROCESS_ERROR = 'PROCESS_ERROR',
    PORT_ERROR = 'PORT_ERROR',
    FILE_ERROR = 'FILE_ERROR',
    DETECTION_ERROR = 'DETECTION_ERROR',
    IPC_ERROR = 'IPC_ERROR',
    CONFIG_ERROR = 'CONFIG_ERROR',
}

interface AppError {
    id: string;
    category: ErrorCategory;
    message: string;
    details?: string;
    stack?: string;
    timestamp: number;
    recoverable: boolean;
    context?: Record<string, unknown>;
}
```

### Error Recovery Strategies

```typescript
const ERROR_RECOVERY: Record<ErrorCategory, RecoveryStrategy> = {
    [ErrorCategory.PORT_ERROR]: {
        maxRetries: 3,
        backoff: 'exponential',
        action: 'findAlternativePort',
    },
    [ErrorCategory.PROCESS_ERROR]: {
        maxRetries: 2,
        backoff: 'linear',
        action: 'restartProcess',
    },
    [ErrorCategory.FILE_ERROR]: {
        maxRetries: 1,
        backoff: 'none',
        action: 'notifyUser',
    },
    [ErrorCategory.DETECTION_ERROR]: {
        maxRetries: 0,
        backoff: 'none',
        action: 'useDefaults',
    },
};
```

### Global Exception Handler

```typescript
// Main process global error handling
process.on('uncaughtException', (error: Error) => {
    const appError = createAppError({
        category: ErrorCategory.PROCESS_ERROR,
        message: error.message,
        stack: error.stack,
        recoverable: false,
    });

    // Log to file
    logger.error('Uncaught Exception', appError);

    // Attempt cleanup
    processManager.cleanupAll();

    // Exit with error code
    app.exit(1);
});

process.on('unhandledRejection', (reason: unknown) => {
    logger.error('Unhandled Rejection', reason);
});
```

---

## Performance Considerations

### Startup Performance

```mermaid
gantt
    title Application Startup Timeline
    dateFormat X
    axisFormat %sms

    section Init
    Electron Launch          :done, 0, 50
    Main Process Init        :done, 50, 100
    Window Creation          :done, 100, 200
    IPC Ready                :done, 200, 250

    section Load
    React Hydration          :active, 250, 350
    Zustand Hydration        :active, 300, 320
    Load Projects from Disk  :active, 320, 400

    section Ready
    UI Render Complete       :milestone, 400, 0
    First Interactive       :milestone, 450, 0
```

### Memory Management

| State | Memory Usage | Notes |
|-------|--------------|-------|
| Cold Start | < 150MB | Empty state, no projects |
| 1 Project Idle | < 200MB | Dev server not running |
| 1 Project Running | < 350MB | + Node.js + npm |
| 5 Projects Loaded | < 250MB | Projects loaded, not running |
| Focus Mode Switch | < 400MB | Peak during restart |

### Optimization Strategies

1. **Lazy Loading**: Load project details on demand
2. **Virtual Scrolling**: For project lists > 100 items
3. **Log Truncation**: Ring buffer prevents unbounded growth
4. **Process Cleanup**: Immediate memory release on stop
5. **Window Recycling**: Reuse windows instead of recreating

---

## Security Considerations

### IPC Security

- All IPC channels are explicitly whitelisted
- No `nodeIntegration` in renderer
- `contextIsolation` always enabled
- Input validation on all IPC handlers

### Process Isolation

- Child processes run in user space
- No elevated privileges required
- Sandboxed file system access

### Data Privacy

- No telemetry or analytics (by default)
- All data stored locally
- No network requests except for dev servers

For detailed security measures, see [SECURITY.md](../security/SECURITY.md).

---

## Next Steps

- [Technical Specifications](../technical/TECHNICAL_SPECIFICATION.md) - Implementation details
- [API Reference](../api/API_REFERENCE.md) - Complete IPC API
- [Design System](../design/DESIGN_SYSTEM.md) - UI components and styles
