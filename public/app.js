'use strict';
// Functional panel (Phase 3). Visual design comes in Phase 4.

const token = document.querySelector('meta[name="localhub-token"]').content;
const $ = (id) => document.getElementById(id);
const status = (text) => { $('status').textContent = text; };

let projects = [];
let ports = [];
let openLog = null; // { id, script }

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-LocalHub-Token': token } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
  return data;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

function button(text, onClick, label) {
  const b = el('button', { type: 'button', textContent: text });
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

const uptime = (s) => s == null ? '-' : s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
const memory = (n) => n == null ? '-' : `${Math.round(n / 2 ** 20)} MB`;
const urlFor = (port) => `http://localhost:${port}/`;

// ---------- projects ----------

async function loadProjects() {
  ({ projects } = await api('GET', '/api/projects'));
  renderProjects();
}

function renderProjects() {
  $('projects-empty').hidden = projects.length > 0;
  $('projects').replaceChildren(...projects.map((p) => {
    const runs = new Map(p.runs.map((r) => [r.script, r]));
    const ownPorts = ports.filter((x) => x.run?.projectId === p.id).map((x) => x.port);
    const head = el('div', { className: 'project-head' },
      el('strong', { textContent: p.name }),
      el('span', { className: 'muted', textContent: ` ${p.path} · ${p.pm || 'no package.json'}` }),
      ...ownPorts.map((port) => el('a', { href: urlFor(port), target: '_blank', rel: 'noreferrer', textContent: ` :${port}` })),
    );
    const install = p.needsInstall && el('p', { className: 'warn' },
      `Install needed: ${p.needsInstall}. `, button(`Run ${p.pm} install`, () => run(p, 'install')));
    const scripts = el('ul', { className: 'scripts' }, ...Object.entries(p.scripts).map(([name, cmd]) => {
      const r = runs.get(name);
      const running = r?.status === 'running';
      return el('li', {},
        el('code', { textContent: name, title: cmd }),
        el('span', { className: 'muted', textContent: running ? ' running' : r ? ` exited (${r.exitCode ?? '-'})` : '' }),
        running ? button('Stop', () => stop(p, name), `Stop ${name} in ${p.name}`) : button('Run', () => run(p, name), `Run ${name} in ${p.name}`),
        r && button('Output', () => showLogs(p, name), `Show output of ${name}`));
    }));
    const installRun = runs.get('install');
    return el('li', { className: 'project' }, head, install, scripts,
      installRun && button('Install output', () => showLogs(p, 'install')),
      button('Remove', () => removeProject(p), `Remove ${p.name} from LocalHub`));
  }));
}

async function run(p, script, force = false) {
  try {
    await api('POST', '/api/run', { id: p.id, script, force });
    status(`Started ${script} in ${p.name}`);
    showLogs(p, script);
  } catch (err) {
    if (err.status === 409 && err.data.conflict) {
      const c = err.data.conflict;
      const what = `${c.name || 'a process'} (PID ${c.pid}${c.source === 'orphan' ? ', orphaned' : ''})`;
      if (confirm(`Port ${c.port} is held by ${what}.\nStop it and start ${script}?`)) return run(p, script, true);
      return;
    }
    status(`Could not start ${script}: ${err.message}`);
  }
  refreshAll();
}

async function stop(p, script) {
  try {
    await api('POST', '/api/stop', { id: p.id, script });
    status(`Stopped ${script} in ${p.name}`);
  } catch (err) {
    status(`Could not stop ${script}: ${err.message}`);
  }
  refreshAll();
}

async function removeProject(p) {
  if (!confirm(`Remove ${p.name} from LocalHub? Files are not touched.`)) return;
  try {
    await api('POST', '/api/projects/remove', { id: p.id });
  } catch (err) {
    status(err.message);
  }
  loadProjects();
}

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = $('add-path').value;
  try {
    if (e.submitter?.value === 'scan') {
      const { found, root } = await api('POST', '/api/projects/scan', { root: value });
      renderScan(found, root);
    } else {
      await api('POST', '/api/projects', { path: value });
      $('add-path').value = '';
      status('Project added');
      loadProjects();
    }
  } catch (err) {
    status(err.message);
  }
});

function renderScan(found, root) {
  const box = $('scan-results');
  if (found.length === 0) return box.replaceChildren(el('p', { textContent: `No package.json found in ${root} (2 levels deep).` }));
  const items = found.map((f) => el('li', {}, el('label', {},
    el('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
    ` ${f.name} `, el('span', { className: 'muted', textContent: f.path + (f.added ? ' (added)' : '') }))));
  const add = button('Add selected', async () => {
    const paths = [...box.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value);
    if (paths.length) await api('POST', '/api/projects', { paths }).catch((err) => status(err.message));
    box.replaceChildren();
    loadProjects();
  });
  box.replaceChildren(el('ul', {}, ...items), add, button('Cancel', () => box.replaceChildren()));
}

// ---------- logs (server-sent events) ----------

async function showLogs(p, script) {
  openLog = { id: p.id, script };
  $('logs-section').hidden = false;
  $('logs-title').textContent = `${p.name} › ${script}`;
  const { lines } = await api('GET', `/api/logs?id=${encodeURIComponent(p.id)}&script=${encodeURIComponent(script)}`);
  $('logs').replaceChildren(...lines.map(logLine));
  $('logs').scrollTop = $('logs').scrollHeight;
}

function logLine(line) {
  return el('div', { className: `log-${line.stream}`, textContent: line.text.replace(/\x1b\[[0-9;]*m/g, '') });
}

$('logs-clear').addEventListener('click', () => $('logs').replaceChildren());
$('logs-close').addEventListener('click', () => { openLog = null; $('logs-section').hidden = true; });

const events = new EventSource(`/api/events?token=${token}`);
events.addEventListener('log', (e) => {
  const line = JSON.parse(e.data);
  if (!openLog || line.key !== `${openLog.id}:${openLog.script}`) return;
  const box = $('logs');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.append(logLine(line));
  if (atBottom) box.scrollTop = box.scrollHeight;
});
events.addEventListener('run', () => refreshAll());
events.addEventListener('error', () => status('Connection to LocalHub lost. Is it still running?'));

// ---------- ports ----------

async function loadPorts() {
  ({ ports } = await api('GET', '/api/ports'));
  renderPorts();
}

function renderPorts() {
  const q = $('filter').value.trim().toLowerCase();
  const showSystem = $('show-system').checked;
  const rows = ports.filter((p) => (showSystem || !['system', 'service'].includes(p.source)) &&
    (!q || [p.port, p.pid, p.name, p.cmd, p.project?.name, p.label, p.source].join(' ').toLowerCase().includes(q)));
  $('ports-empty').hidden = rows.length > 0;
  $('ports').querySelector('tbody').replaceChildren(...rows.map((p) => {
    const health = el('td', { className: 'health' }, button('Check', () => check(p, health), `Check HTTP on port ${p.port}`));
    const actions = el('td', {},
      button('Open', () => window.open(urlFor(p.port), '_blank', 'noreferrer'), `Open port ${p.port} in browser`),
      button('Copy URL', () => navigator.clipboard.writeText(urlFor(p.port)).then(() => status(`Copied ${urlFor(p.port)}`)), `Copy URL for port ${p.port}`),
      button('Label', () => label(p), `Set label for port ${p.port}`),
      p.protected ? el('span', { className: 'muted', textContent: ' protected', title: p.protected })
        : button('Stop', () => kill(p), `Stop ${p.name || 'process'} on port ${p.port}`));
    return el('tr', {},
      el('td', { className: 'mono', textContent: p.port }),
      el('td', { title: p.cmd || '' }, `${p.name || '?'} `, el('span', { className: 'muted mono', textContent: p.pid ?? '' })),
      el('td', { textContent: p.source + (p.stale ? ', stale' : '') }),
      el('td', { textContent: [p.label, p.project?.name].filter(Boolean).join(' · ') || '-', title: p.project?.path || '' }),
      el('td', { textContent: uptime(p.uptime) }),
      el('td', { textContent: memory(p.memory) }),
      health, actions);
  }));
}

async function check(p, cell) {
  cell.textContent = '…';
  const r = await api('GET', `/api/check?port=${p.port}`).catch((err) => ({ ok: false, error: err.message }));
  cell.textContent = r.ok ? `${r.status} · ${r.ms} ms` : `✕ ${r.error}`;
}

async function label(p) {
  const value = prompt(`Label for port ${p.port} (empty to remove):`, p.label || '');
  if (value === null) return;
  await api('POST', '/api/labels', { port: p.port, label: value }).catch((err) => status(err.message));
  loadPorts();
}

async function kill(p) {
  const who = `${p.name || 'process'} (PID ${p.pid})${p.project ? ` from ${p.project.name}` : ''}`;
  if (!confirm(`Stop ${who} on port ${p.port} and its child processes?`)) return;
  try {
    const r = await api('POST', '/api/kill', { port: p.port, pid: p.pid });
    status(`Stopped PID ${p.pid}${r.forced ? ' (forced)' : ''}`);
  } catch (err) {
    status(`Could not stop PID ${p.pid}: ${err.message}`);
  }
  refreshAll();
}

$('filter').addEventListener('input', renderPorts);
$('show-system').addEventListener('change', renderPorts);
$('refresh').addEventListener('click', () => refreshAll());

// ---------- network ----------

api('GET', '/api/network').then(({ networks }) => { if (networks[0]) $('cidr').value = networks[0].cidr; });

$('scan-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  status('Scanning network…');
  try {
    const r = await api('POST', '/api/scan', { cidr: $('cidr').value.trim() || undefined });
    $('hosts').hidden = false;
    $('hosts').querySelector('tbody').replaceChildren(...r.hosts.map((h) => el('tr', {},
      el('td', { className: 'mono', textContent: h.host }),
      el('td', { textContent: h.hostname || '-' }),
      el('td', {}, ...h.ports.map((port) => el('a', { href: `http://${h.host}:${port}/`, target: '_blank', rel: 'noreferrer', className: 'mono', textContent: `${port} ` }))))));
    status(`Scan of ${r.cidr}: ${r.hosts.length} host(s) with open dev ports (${(r.ms / 1000).toFixed(1)} s)`);
  } catch (err) {
    status(`Scan failed: ${err.message}`);
  }
});

// ---------- refresh ----------

let refreshing = null;
function refreshAll() {
  refreshing ??= Promise.all([loadPorts(), loadProjects()])
    .catch((err) => status(`Could not load: ${err.message}`))
    .finally(() => { refreshing = null; });
  return refreshing;
}

refreshAll();
setInterval(() => { if (!document.hidden) refreshAll(); }, 5000);
