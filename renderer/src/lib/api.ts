const API_BASE = '/api';
const WS_BASE = 'ws://localhost:3001/ws';

class ApiClient {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private listeners: Map<string, Set<(data: any) => void>> = new Map();

  async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers
      }
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    return response.json();
  }

  // Projects
  async getProjects() {
    return this.request<{ projects: any[] }>('/projects');
  }

  async addProject(path: string) {
    return this.request<{ project: any }>('/projects', {
      method: 'POST',
      body: JSON.stringify({ path })
    });
  }

  async removeProject(id: string) {
    return this.request(`/projects/${id}`, { method: 'DELETE' });
  }

  async startProject(id: string) {
    return this.request(`/projects/${id}/start`, { method: 'POST' });
  }

  async stopProject(id: string) {
    return this.request(`/projects/${id}/stop`, { method: 'POST' });
  }

  async restartProject(id: string) {
    return this.request(`/projects/${id}/restart`, { method: 'POST' });
  }

  async getProject(id: string) {
    return this.request<{ project: any }>(`/projects/${id}`);
  }

  async updateProject(id: string, updates: any) {
    return this.request<{ project: any }>(`/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates)
    });
  }

  // System
  async selectFolder() {
    return this.request<{ path: string }>('/system/select-folder', { method: 'POST' });
  }

  async openFolder(path: string) {
    return this.request('/system/open-folder', {
      method: 'POST',
      body: JSON.stringify({ path })
    });
  }

  async openEditor(path: string, editor?: string) {
    return this.request('/system/open-editor', {
      method: 'POST',
      body: JSON.stringify({ path, editor })
    });
  }

  async openTerminal(projectId: string) {
    return this.request(`/projects/${projectId}/terminal`, { method: 'POST' });
  }

  // Ports
  async checkPort(port: number) {
    return this.request<{ port: number; inUse: boolean }>(`/ports/check/${port}`);
  }

  async findPort(min: number, max: number) {
    return this.request<{ port: number }>('/ports/find', {
      method: 'POST',
      body: JSON.stringify({ min, max })
    });
  }

  async killPort(port: number) {
    return this.request('/ports/kill', {
      method: 'POST',
      body: JSON.stringify({ port })
    });
  }

  // Settings
  async getSettings() {
    return this.request<{ settings: any }>('/settings');
  }

  async updateSettings(settings: any) {
    return this.request('/settings', {
      method: 'POST',
      body: JSON.stringify(settings)
    });
  }

  // Git
  async getGitBranch(projectPath: string) {
    return this.request<{ branch: string | null }>('/git/branch', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  }

  async getGitStatus(projectPath: string) {
    return this.request<{ clean: boolean; changes: number }>('/git/status', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  }

  // Scripts
  async getPackageScripts(projectPath: string) {
    return this.request<{ scripts: Record<string, string> }>('/scripts', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  }

  async runScript(projectId: string, script: string) {
    return this.request('/scripts/run', {
      method: 'POST',
      body: JSON.stringify({ projectId, script })
    });
  }

  // Env
  async readEnv(projectPath: string) {
    return this.request<{ env: Record<string, string> }>('/env', {
      method: 'POST',
      body: JSON.stringify({ projectPath })
    });
  }

  async writeEnv(projectPath: string, env: Record<string, string>) {
    return this.request('/env', {
      method: 'PUT',
      body: JSON.stringify({ projectPath, env })
    });
  }

  // WebSocket
  connect(onOpen?: () => void) {
    if (this.ws?.readyState === WebSocket.OPEN) return;

    this.ws = new WebSocket(WS_BASE);

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      onOpen?.();
    };

    this.ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        this.emit(message.type, message);
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };

    this.ws.onclose = () => {
      this.scheduleReconnect(onOpen);
    };

    this.ws.onerror = (error) => {
      console.error('WS error:', error);
    };
  }

  private scheduleReconnect(onOpen?: () => void) {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) return;

    this.reconnectAttempts++;
    setTimeout(() => {
      this.connect(onOpen);
    }, this.reconnectDelay * this.reconnectAttempts);
  }

  disconnect() {
    this.ws?.close();
    this.ws = null;
  }

  subscribe(projectId: string) {
    this.send({ type: 'subscribe', projectId });
  }

  sendTerminalInput(projectId: string, data: string) {
    this.send({ type: 'terminal_input', projectId, data });
  }

  resizeTerminal(projectId: string, cols: number, rows: number) {
    this.send({ type: 'terminal_resize', projectId, cols, rows });
  }

  private send(message: any) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  on(type: string, callback: (data: any) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(callback);
    return () => this.off(type, callback);
  }

  off(type: string, callback: (data: any) => void) {
    this.listeners.get(type)?.delete(callback);
  }

  private emit(type: string, data: any) {
    this.listeners.get(type)?.forEach(cb => cb(data));
  }
}

export const api = new ApiClient();