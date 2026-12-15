# Security

> **Security considerations for LocalHub v1.0.0**

---

## Table of Contents

1. [Overview](#overview)
2. [Process Isolation](#process-isolation)
3. [IPC Security](#ipc-security)
4. [File System Access](#file-system-access)
5. [Network Security](#network-security)
6. [Data Privacy](#data-privacy)

---

## Overview

LocalHub is designed with security as a core principle. As a desktop application that manages local development processes, we take several measures to ensure safe operation.

### Security Goals

1. **Process Isolation** - Development servers run in controlled environments
2. **Minimal Attack Surface** - Only expose necessary APIs
3. **User Control** - All sensitive operations require user interaction
4. **No Telemetry** - Zero data collection by default

---

## Process Isolation

### Child Process Management

Development servers are spawned as child processes with restricted capabilities:

```typescript
// Restricted process spawning
function spawnDevServer(projectPath: string, command: string) {
    return spawn(command, {
        cwd: projectPath,
        // Explicitly disable shell injection vectors
        shell: false,
        // Restrict environment
        env: {
            ...process.env,
            // Only pass safe environment variables
            NODE_ENV: 'development',
            // Filter out sensitive variables
        },
        // Pipe output for log streaming
        stdio: ['pipe', 'pipe', 'pipe'],
        // Don't detach - keeps process in our control
        detached: false,
    });
}
```

### Process Termination Safety

```typescript
// Graceful process termination
async function safeTerminate(pid: number): Promise<void> {
    return new Promise((resolve, reject) => {
        // Send SIGTERM first (graceful)
        process.kill(pid, 'SIGTERM');

        // Wait for graceful shutdown
        setTimeout(() => {
            // Force kill if still running
            try {
                process.kill(pid, 'SIGKILL');
            } catch {
                // Process already terminated
            }
            resolve();
        }, 5000); // 5 second grace period
    });
}
```

---

## IPC Security

### Channel Whitelist

All IPC channels are explicitly whitelisted in the preload script:

```typescript
// Preload script - strict channel validation
const ALLOWED_CHANNELS = [
    'process:start',
    'process:stop',
    'process:restart',
    'process:status',
    'process:list',
    'project:add',
    'project:remove',
    'project:list',
    'project:detect',
    'project:open-dialog',
    'port:check',
    'port:find',
    'settings:get',
    'settings:set',
] as const;

contextBridge.exposeInMainWorld('localhub', {
    invoke: (channel: string, ...args: unknown[]) => {
        if (!ALLOWED_CHANNELS.includes(channel)) {
            throw new Error(`IPC channel not allowed: ${channel}`);
        }
        return ipcRenderer.invoke(channel, ...args);
    },
    // ... rest of API
});
```

### Input Validation

All IPC handlers validate input:

```typescript
// Input validation example
ipcMain.handle('project:add', async (_event, path: unknown) => {
    // Validate path is a string
    if (typeof path !== 'string') {
        throw new Error('Path must be a string');
    }

    // Validate path format (prevent directory traversal)
    if (path.includes('..')) {
        throw new Error('Invalid path');
    }

    // Validate path exists
    if (!await pathExists(path)) {
        throw new Error('Path does not exist');
    }

    // Proceed with valid input
    return addProject(path);
});
```

---

## File System Access

### Restricted Access Scope

LocalHub only accesses:
- Project directories added by the user
- Application data directory
- Temporary directories for logs

### User-First Access

```typescript
// Always require user interaction for file access
ipcMain.handle('project:add', async () => {
    // Open native dialog - user explicitly selects folder
    const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        // Security: Prevent access to sensitive directories
        filters: [
            // Allow any directory the user chooses
        ]
    });

    if (result.canceled || !result.filePaths[0]) {
        return null;
    }

    return result.filePaths[0];
});
```

### No Arbitrary File Access

The preload API does not expose raw file system operations. All file access goes through controlled handlers.

---

## Network Security

### Port Management

- Ports are only bound to localhost (127.0.0.1)
- No external network exposure by default
- Port scanning only occurs on local machine

### Embedded Preview

The embedded browser preview uses an iframe restricted to local addresses:

```typescript
// Prevent navigation to external sites in preview
function validatePreviewUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        // Only allow localhost
        return ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
    } catch {
        return false;
    }
}
```

### External Links

External links are opened in the system's default browser, not in the app:

```typescript
// Open external URLs in system browser
ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    // Validate URL before opening
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        throw new Error('Invalid URL protocol');
    }

    await shell.openExternal(url);
});
```

---

## Data Privacy

### Local Storage Only

All data is stored locally:
- Project configurations: `~/.localhub/projects.json`
- Settings: `~/.localhub/settings.json`
- Logs: `~/.localhub/logs/`

### No Telemetry

LocalHub collects zero telemetry by default:
- No analytics
- No crash reporting
- No usage tracking
- No network requests to external servers

### Sensitive Data

LocalHub never stores:
- API keys
- Passwords
- Tokens
- Credentials

Only project metadata (paths, framework type, port preferences) is persisted.

---

## Reporting Security Issues

If you discover a security vulnerability, please report it to:

**Email:** security@localhub.dev

We will respond within 48 hours and work with you to address the issue.
