// MCP server over stdio (newline-delimited JSON-RPC), so coding agents can see and manage local
// ports and project scripts. Every action goes through the panel's HTTP API, so the same checks
// apply (protected processes, PID re-check, script names from package.json). Dual-era: answers
// modern per-request `_meta` (2026-07-28) and the legacy `initialize` handshake.
import readline from 'node:readline';
import { connect, oldHubMessage, otherVersion, startOrAttach } from './tui/client.js';
import { strip } from './tui/term.js';

const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const INSTRUCTIONS = 'LocalHub sees every listening TCP port on this computer and the tasks of registered projects '
  + '(package.json scripts, Python, Go and Rust commands, and the user\'s own commands). Use list_ports before stopping anything; stop_port refuses system processes and stops '
  + 'Docker containers instead of Docker itself. Scripts started here stop when LocalHub exits, unless a LocalHub '
  + 'panel or terminal UI was already running.';

const portArg = { type: 'integer', minimum: 1, maximum: 65535, description: 'TCP port number' };
const projectArg = { type: 'string', description: 'Project name or id, as list_projects returns it' };

export const TOOLS = [
  {
    name: 'list_ports',
    description: 'List listening TCP ports with the owning process, project, source (localhub, external, orphan, docker, system), uptime, memory and whether other devices on the network can reach it.',
    inputSchema: { type: 'object', properties: { filter: { type: 'string', enum: ['dev', 'all', 'exposed', 'orphan'], description: 'dev (default) hides system processes; exposed: reachable from the network; orphan: dev servers whose terminal is gone' }, port: portArg } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'stop_port',
    description: 'Free a port: stops the process tree listening on it (or its Docker container). Refuses system processes and LocalHub itself.',
    inputSchema: { type: 'object', properties: { port: portArg }, required: ['port'] },
    annotations: { destructiveHint: true, idempotentHint: true },
  },
  {
    name: 'check_port',
    description: 'HTTP GET http://localhost:<port>/ and report the status code and response time, or why it failed.',
    inputSchema: { type: 'object', properties: { port: portArg }, required: ['port'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_projects',
    description: 'List projects registered in LocalHub with their kind (node, python, go, rust), tasks (name -> command) and which are running (with PID and port).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'run_script',
    description: 'Start a task of a registered project (a package.json script, a Python, Go or Rust command, or one the user defined). If the port the project used last time is held by another process, fails unless force is true, which stops that process first.',
    inputSchema: { type: 'object', properties: { project: projectArg, script: { type: 'string', description: 'Task name from list_projects, or "install"' }, force: { type: 'boolean' }, wait: { type: 'boolean', description: 'Wait (up to 30 s) until it listens, prints an address, finishes or fails, then return its URL and first output. Default true.' } }, required: ['project', 'script'] },
    annotations: { destructiveHint: false },
  },
  {
    name: 'start_project',
    description: 'Start a project\'s whole stack in order (its "Start together" list: Compose services, then its main task, or the order the user set), waiting for each step to be ready. Says which step failed, if one did.',
    inputSchema: { type: 'object', properties: { project: projectArg }, required: ['project'] },
    annotations: { destructiveHint: false },
  },
  {
    name: 'restart_script',
    description: 'Stop a task of a registered project if it runs, start it again and wait until it is ready; returns its URL and first output, or why it failed.',
    inputSchema: { type: 'object', properties: { project: projectArg, script: { type: 'string' } }, required: ['project', 'script'] },
    annotations: { destructiveHint: true },
  },
  {
    name: 'stop_script',
    description: 'Stop a running script of a registered project and its child processes.',
    inputSchema: { type: 'object', properties: { project: projectArg, script: { type: 'string' } }, required: ['project', 'script'] },
    annotations: { destructiveHint: true, idempotentHint: true },
  },
  {
    name: 'list_shares',
    description: 'Dev servers the user is sharing over the internet through Cloudflare Tunnel: address, target, expiry and request count. Sharing is started only by the user.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_failures',
    description: 'Scripts that exited with an error, newest first: project, command, exit code, a one-line summary of the error and the last lines of output. Use it to find out why a dev server or build broke, then fix the code.',
    inputSchema: { type: 'object', properties: { project: { ...projectArg, description: 'Only this project (name or id); all projects when left out' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_logs',
    description: 'Recent output (stdout and stderr) of a script LocalHub started, optionally only the lines containing some text (an error, a URL, a file name).',
    inputSchema: { type: 'object', properties: { project: projectArg, script: { type: 'string' }, lines: { type: 'integer', minimum: 1, maximum: 1000, description: 'default 100' }, match: { type: 'string', description: 'Keep only lines containing this text (case-insensitive)' } }, required: ['project', 'script'] },
    annotations: { readOnlyHint: true },
  },
];

class ToolError extends Error {}

function portView(p) {
  return {
    port: p.port, url: p.url, pid: p.pid, process: p.name, source: p.source, exposed: p.exposed, addresses: p.addresses,
    project: p.project?.name ?? null, projectPath: p.project?.path ?? null, container: p.container, label: p.label,
    script: p.run?.script ?? null, uptimeSeconds: p.uptime, memoryBytes: p.memory, stale: p.stale, protected: p.protected, command: p.cmd,
  };
}

const isSystem = (p) => ['system', 'service', 'self'].includes(p.source);

async function findProject(api, ref) {
  const { projects } = await api.get('/api/projects');
  const want = String(ref ?? '').toLowerCase();
  const hits = projects.filter((p) => p.id === ref || p.name.toLowerCase() === want);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new ToolError(`Several projects are named "${ref}"; use one of these ids: ${hits.map((p) => p.id).join(', ')}`);
  throw new ToolError(`No project "${ref}". Registered: ${projects.map((p) => p.name).join(', ') || 'none (add one in the LocalHub panel)'}`);
}

// Starts a task and, with wait, reports how it went: its URL once it is ready, or why it is not,
// with the first lines of output either way, so the agent rarely needs a get_logs call after.
async function startAndReport(api, project, script, { force = false, wait = true } = {}) {
  let res;
  try {
    res = await api.post('/api/run', { id: project.id, script, force, wait });
  } catch (err) {
    const c = err.body?.conflict;
    if (c) throw new ToolError(`${err.message}. Call again with force: true to stop ${c.name || 'it'} (PID ${c.pid}) first.`);
    throw err;
  }
  const started = { project: project.name, script, pid: res.run.pid };
  if (!wait) return { started, note: 'Use get_logs to see its output and the URL it prints.' };
  const { lines } = await api.get(`/api/logs?id=${encodeURIComponent(project.id)}&script=${encodeURIComponent(script)}`);
  const output = lines.slice(-30).map((l) => strip(l.text)).join('\n');
  if (!res.ready) throw new ToolError(`${script} in ${project.name} did not start: ${res.reason}.\n${output}`);
  return { started, state: res.run.status === 'running' ? 'running' : `finished (exit code ${res.run.exitCode})`, url: res.url, port: res.port, output };
}

// Runs one tool against the LocalHub HTTP API. Returns plain data; throws ToolError for user errors.
export async function callTool(api, name, args = {}) {
  // "Agents can only look": every tool that changes something refuses while the setting is on.
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool?.annotations.readOnlyHint && (await api.get('/api/settings')).settings.agentsReadOnly) {
    throw new ToolError(`${name} is turned off: in LocalHub's settings, "Agents can only look" is on. Ask the user to run it, or to turn that setting off.`);
  }
  const port = args.port;
  if ((port !== undefined || ['stop_port', 'check_port'].includes(name)) && !(Number.isInteger(port) && port >= 1 && port <= 65535)) {
    throw new ToolError('port must be an integer from 1 to 65535');
  }
  switch (name) {
    case 'list_ports': {
      const filter = args.filter ?? 'dev';
      const keep = { dev: (p) => !isSystem(p), all: () => true, exposed: (p) => p.exposed && !isSystem(p), orphan: (p) => p.source === 'orphan' }[filter];
      if (!keep) throw new ToolError(`Unknown filter "${filter}"`);
      const ports = (await api.get('/api/ports')).ports.filter((p) => keep(p) && (args.port === undefined || p.port === args.port));
      return { ports: ports.map(portView) };
    }
    case 'stop_port': {
      const owners = (await api.get('/api/ports')).ports.filter((p) => p.port === args.port);
      if (owners.length === 0) return { stopped: [], note: `Nothing is listening on port ${args.port}` };
      const container = owners.find((p) => p.container)?.container;
      if (container) {
        await api.post('/api/docker/stop', { id: container.id });
        return { stopped: [{ container: container.name, image: container.image }] };
      }
      const blocked = owners.find((p) => p.protected);
      if (blocked) throw new ToolError(`Refusing to stop PID ${blocked.pid} (${blocked.name}): ${blocked.protected}`);
      if (owners.some((p) => p.userProtected)) throw new ToolError(`Port ${args.port} is protected in LocalHub's port settings; the user has to stop it.`);
      const stopped = [];
      for (const pid of new Set(owners.map((p) => p.pid))) {
        const r = await api.post('/api/kill', { port: args.port, pid });
        stopped.push({ pid, process: owners.find((p) => p.pid === pid).name, children: r.tree.length - 1, forced: r.forced });
      }
      return { stopped };
    }
    case 'check_port':
      return api.get(`/api/check?port=${encodeURIComponent(args.port)}`);
    case 'list_projects': {
      const { projects } = await api.get('/api/projects');
      return {
        projects: projects.map((p) => ({
          id: p.id, name: p.name, url: p.url, path: p.path, kind: p.kind, framework: p.framework, packageManager: p.kinds?.includes('node') ? p.pm : null, scripts: p.scripts, mainScript: p.main ?? null, needsInstall: p.needsInstall,
          defaultScript: p.defaultScript ?? null, port: p.port ?? p.lastPort ?? null,
          running: p.runs.filter((r) => r.status === 'running').map((r) => ({ script: r.script, pid: r.pid, port: r.logPort ?? p.lastPort, startedAt: new Date(r.startedAt).toISOString() })),
        })),
      };
    }
    case 'list_shares': {
      const { shares } = await api.get('/api/shares');
      return { shares: shares.map((s) => ({ name: s.name, url: s.url, kind: s.kind, target: s.target, password: !!s.password, viewOnly: s.viewOnly, expiresAt: s.expiresAt ? new Date(s.expiresAt).toISOString() : null, requests: s.stats.requests })) };
    }
    case 'get_failures': {
      const project = args.project === undefined ? null : await findProject(api, args.project);
      const { failures } = await api.get('/api/failures');
      const list = failures.filter((f) => !project || f.projectId === project.id);
      return list.length
        ? { failures: list.map((f) => ({ project: f.project, path: f.path, script: f.script, command: f.command, exitCode: f.exitCode, at: new Date(f.at).toISOString(), summary: f.summary, output: f.lines.join('\n') })) }
        : { failures: [], note: 'No script has failed since LocalHub started.' };
    }
    case 'run_script':
      return startAndReport(api, await findProject(api, args.project), args.script, { force: args.force === true, wait: args.wait !== false });
    case 'restart_script': {
      const project = await findProject(api, args.project);
      if (project.runs.some((r) => r.script === args.script && r.status === 'running')) await api.post('/api/stop', { id: project.id, script: args.script });
      return startAndReport(api, project, args.script, { wait: true });
    }
    case 'start_project': {
      const project = await findProject(api, args.project);
      return api.post('/api/projects/start-together', { id: project.id });
    }
    case 'stop_script': {
      const project = await findProject(api, args.project);
      await api.post('/api/stop', { id: project.id, script: args.script });
      return { stopped: { project: project.name, script: args.script } };
    }
    case 'get_logs': {
      const project = await findProject(api, args.project);
      const n = Math.min(1000, Math.max(1, Number(args.lines) || 100));
      const { lines } = await api.get(`/api/logs?id=${encodeURIComponent(project.id)}&script=${encodeURIComponent(args.script)}`);
      if (lines.length === 0) return { output: '', note: `${args.script} has no output; it has not run since LocalHub started` };
      const needle = typeof args.match === 'string' && args.match ? args.match.toLowerCase() : null;
      const text = lines.map((l) => strip(l.text)).filter((l) => !needle || l.toLowerCase().includes(needle));
      return { output: text.slice(-n).join('\n'), ...(needle && { matched: text.length }) };
    }
    default:
      return undefined;
  }
}

const rpcError = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data && { data }) } });

// One JSON-RPC message in, one response (or null for notifications) out.
export async function handle(msg, { version, getApi }) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id ?? null, -32600, 'Invalid request');
  const { id, method, params = {} } = msg;
  if (id === undefined) return null; // notification (initialized, cancelled, ...)
  const ok = (result) => ({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } });

  const requested = params._meta?.[VERSION_KEY];
  if (requested !== undefined && ![...MODERN, ...LEGACY].includes(requested) && method !== 'initialize') {
    return rpcError(id, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested });
  }
  switch (method) {
    case 'initialize': {
      const protocolVersion = LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0];
      return ok({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'lochub', version }, instructions: INSTRUCTIONS });
    }
    case 'server/discover':
      return ok({ supportedVersions: [...MODERN, ...LEGACY], capabilities: { tools: {} }, _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'lochub', version } }, instructions: INSTRUCTIONS });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      if (!TOOLS.some((t) => t.name === params.name)) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
      try {
        let data;
        try {
          data = await callTool(await getApi(), params.name, params.arguments ?? {});
        } catch (err) {
          // LocalHub restarted (after an update, say): its token changed or the old connection is
          // gone. Connect again once and repeat the call; a tool error is not retried.
          if (err instanceof ToolError || !(err.status === 403 || err.name === 'TypeError' || err.cause)) throw err;
          data = await callTool(await getApi(true), params.name, params.arguments ?? {});
        }
        return ok({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data });
      } catch (err) {
        // Tool failures are results the model can read and act on, not protocol errors.
        return ok({ content: [{ type: 'text', text: err.message }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

export async function runMcp({ port, version }) {
  // stdout carries only protocol messages; anything else goes to stderr.
  console.log = console.error;
  let server = null;
  let apiPromise = null;
  // The panel server starts on the first tool call, so a client can list tools even if the port is busy.
  const getApi = (fresh = false) => {
    if (fresh) apiPromise = null;
    return getApiOnce();
  };
  const getApiOnce = () => (apiPromise ??= (async () => {
    server = await startOrAttach(port, version);
    const other = server ? null : await otherVersion(port, version);
    if (other) console.error(`[lochub] ${oldHubMessage(other, version, port)}`);
    return connect(port);
  })().catch((err) => {
    apiPromise = null;
    throw err;
  }));

  const write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  const pending = new Set();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return write(rpcError(null, -32700, 'Parse error'));
    }
    const job = handle(msg, { version, getApi }).then((res) => res && write(res), (err) => write(rpcError(msg.id ?? null, -32603, err.message)));
    pending.add(job);
    job.finally(() => pending.delete(job));
  });
  rl.on('close', async () => {
    await Promise.allSettled([...pending]);
    if (server) await server.shutdown().catch(() => {});
    process.exit(0);
  });
}
