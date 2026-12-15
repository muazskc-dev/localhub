/**
 * LocalHub - Combined Server
 * Serves the UI and provides the API
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const { existsSync, readFileSync } = require('fs');
const crypto = require('crypto');

// Configuration
const PORT = 3001;
const UI_PORT = 3000;

// In-memory stores
const projects = new Map();
const usedPorts = new Set();
const processMap = new Map();
const logBuffers = new Map();

// Create Express app
const app = express();
app.use(cors());
app.use(express.json());

// Serve the UI from LocalHubOSSProject
const uiPath = path.join(__dirname, '..', 'LocalHubOSSProject', 'index.html');

// API Routes

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// Get all projects
app.get('/api/projects', (req, res) => {
  res.json({ success: true, projects: Array.from(projects.values()) });
});

// Add project
app.post('/api/projects', async (req, res) => {
  try {
    const { path: projectPath } = req.body;
    if (!projectPath) {
      return res.status(400).json({ success: false, error: 'Path required' });
    }

    // Detect framework
    const detection = detectFramework(projectPath);
    const port = await findAvailablePort(3000, 9000);

    const project = {
      id: crypto.randomUUID(),
      name: detection.name || projectPath.split(/[\\/]/).pop() || 'Unknown',
      path: projectPath,
      framework: detection.framework,
      packageManager: detection.packageManager,
      devCommand: detection.devCommand,
      port,
      status: 'stopped',
      lastOpened: Date.now(),
      favorite: false,
      pid: null
    };

    projects.set(project.id, project);
    broadcastProjects();
    res.json({ success: true, project });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Start project
app.post('/api/projects/:id/start', async (req, res) => {
  try {
    const { id } = req.params;
    const project = projects.get(id);
    if (!project) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const port = project.port || await findAvailablePort(3000, 9000);

    // Start the dev server
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'cmd.exe' : '/bin/bash';
    const shellArgs = isWindows ? ['/c'] : ['-c'];

    const command = project.devCommand || 'npm run dev';
    const fullCommand = shellArgs.concat(command).join(' ');

    const child = spawn(shell, shellArgs.concat(fullCommand), {
      cwd: project.path,
      env: { ...process.env, PORT: port.toString(), NODE_ENV: 'development' },
      shell: false,
      windowsHide: true
    });

    processMap.set(id, { child, port });

    // Capture output
    child.stdout?.on('data', (data) => {
      addLog(id, 'stdout', data.toString());
    });
    child.stderr?.on('data', (data) => {
      addLog(id, 'stderr', data.toString());
    });
    child.on('exit', (code) => {
      addLog(id, 'exit', `Process exited with code ${code}`);
      processMap.delete(id);
      project.status = 'stopped';
      project.pid = null;
      broadcastProjects();
    });

    project.status = 'starting';
    project.pid = child.pid;
    project.port = port;

    // Wait for server to be ready
    setTimeout(() => {
      project.status = 'running';
      broadcastProjects();
    }, 3000);

    broadcastProjects();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Stop project
app.post('/api/projects/:id/stop', (req, res) => {
  const { id } = req.params;
  const project = projects.get(id);
  const proc = processMap.get(id);

  if (proc) {
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/F', '/PID', proc.child.pid.toString()]);
      } else {
        proc.child.kill('SIGTERM');
      }
    } catch (e) {
      console.error('Kill error:', e);
    }
    processMap.delete(id);
  }

  if (project) {
    project.status = 'stopped';
    project.pid = null;
    broadcastProjects();
  }

  res.json({ success: true });
});

// Remove project
app.delete('/api/projects/:id', (req, res) => {
  const { id } = req.params;

  // Stop if running
  const proc = processMap.get(id);
  if (proc) {
    try {
      proc.child.kill('SIGTERM');
    } catch (e) {}
    processMap.delete(id);
  }

  projects.delete(id);
  broadcastProjects();
  res.json({ success: true });
});

// Update project
app.post('/api/projects/:id/update', (req, res) => {
  const { id } = req.params;
  const project = projects.get(id);
  if (project) {
    Object.assign(project, req.body);
    broadcastProjects();
  }
  res.json({ success: true });
});

// Get project scripts
app.get('/api/projects/:id/scripts', (req, res) => {
  const { id } = req.params;
  const project = projects.get(id);
  if (!project) return res.json({});

  const pkgPath = path.join(project.path, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      return res.json(pkg.scripts || {});
    } catch (e) {}
  }
  res.json({});
});

// Select folder (placeholder - would need Electron for real dialog)
app.get('/api/select-folder', (req, res) => {
  res.json({ success: false, error: 'Not implemented in standalone mode' });
});

// Serve UI
app.get('/', (req, res) => {
  if (existsSync(uiPath)) {
    res.sendFile(uiPath);
  } else {
    res.send('<html><body><h1>LocalHub</h1><p>index.html not found at: ' + uiPath + '</p></body></html>');
  }
});

// Helper functions

function detectFramework(projectPath) {
  const pkgPath = path.join(projectPath, 'package.json');
  let pkg = { name: '', scripts: {} };

  if (existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    } catch (e) {}
  }

  let framework = 'unknown';
  let devCommand = pkg.scripts?.dev || pkg.scripts?.start || 'npm start';
  let packageManager = 'npm';

  if (pkg.dependencies?.next || pkg.devDependencies?.next) framework = 'nextjs';
  else if (pkg.devDependencies?.vite) framework = 'vite';
  else if (pkg.dependencies?.react) framework = 'react';
  else if (pkg.dependencies?.vue) framework = 'vue';
  else if (pkg.dependencies?.svelte) framework = 'svelte';

  if (existsSync(path.join(projectPath, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
  else if (existsSync(path.join(projectPath, 'yarn.lock'))) packageManager = 'yarn';
  else if (existsSync(path.join(projectPath, 'bun.lockb'))) packageManager = 'bun';

  return { name: pkg.name, framework, devCommand, packageManager };
}

async function findAvailablePort(min, max) {
  const { createServer } = require('net');
  for (let port = min; port <= max; port++) {
    if (!usedPorts.has(port)) {
      const available = await new Promise(resolve => {
        const server = createServer()
          .once('error', () => resolve(false))
          .once('listening', () => {
            server.close();
            resolve(true);
          })
          .listen(port);
      });
      if (available) {
        usedPorts.add(port);
        return port;
      }
    }
  }
  throw new Error('No available ports');
}

function addLog(projectId, type, data) {
  const buffer = logBuffers.get(projectId) || [];
  buffer.push({ type, data, timestamp: Date.now() });
  if (buffer.length > 1000) buffer.shift();
  logBuffers.set(projectId, buffer);

  // Broadcast to WebSocket
  const message = JSON.stringify({ type: 'log', projectId, logType: type, data, timestamp: Date.now() });
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(message);
  });
}

function broadcastProjects() {
  const message = JSON.stringify({
    type: 'projects_update',
    projects: Array.from(projects.values())
  });
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(message);
  });
}

// Create HTTP server
const server = http.createServer(app);

// WebSocket server
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  console.log('WebSocket client connected');

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'subscribe' && msg.projectId) {
        ws.projectId = msg.projectId;
        // Send buffered logs
        const buffer = logBuffers.get(msg.projectId);
        if (buffer) {
          buffer.forEach(log => {
            ws.send(JSON.stringify({ type: 'log', ...log }));
          });
        }
      }
      if (msg.type === 'terminal_input' && msg.projectId) {
        const proc = processMap.get(msg.projectId);
        if (proc?.child?.stdin?.writable) {
          proc.child.stdin.write(msg.data);
        }
      }
    } catch (e) {
      console.error('WS message error:', e);
    }
  });

  ws.on('close', () => {
    console.log('WebSocket client disconnected');
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`LocalHub server running on http://localhost:${PORT}`);
  console.log(`UI: http://localhost:${PORT}/`);
  console.log(`API: http://localhost:${PORT}/api`);
  console.log(`WebSocket: ws://localhost:${PORT}/ws`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  for (const [id, proc] of processMap) {
    try {
      proc.child.kill('SIGTERM');
    } catch (e) {}
  }
  server.close();
  process.exit();
});
