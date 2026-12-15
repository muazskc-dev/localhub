'use strict';

const token = document.querySelector('meta[name="localhub-token"]').content;
const $ = (id) => document.getElementById(id);

const state = {
  tab: 'projects',
  projects: null, // null = not loaded yet
  ports: null,
  portsError: null,
  projectsError: null,
  health: new Map(), // port -> health result
  openLog: null, // { id, script, name }
  network: null, // last scan result
  scanning: false,
};

// ---------- helpers ----------

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-LocalHub-Token': token } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else if (k in node && !k.includes('-')) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

// Static icon markup (never contains user data).
const ICONS = {
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>',
  wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/></svg>',
  dot: '<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="3" fill="currentColor"/></svg>',
};
const icon = (name) => { const s = el('span', { 'aria-hidden': 'true' }); s.innerHTML = ICONS[name]; return s.firstChild; };

function button(text, onClick, { variant, size, label, title } = {}) {
  return el('button', { type: 'button', class: 'btn', 'data-variant': variant, 'data-size': size, 'aria-label': label, title, on: { click: onClick } }, text);
}

// Color never carries meaning alone: every badge has text (and a dot for live states).
function badge(text, tone, dot = false) {
  return el('span', { class: 'badge', 'data-tone': tone }, dot && icon('dot'), text);
}

function emptyState({ iconName, title, text, action, tone }) {
  return el('div', { class: 'empty', 'data-tone': tone },
    el('div', { class: 'empty-icon' }, icon(iconName)),
    el('h3', { text: title }),
    text && el('p', { text }),
    action);
}

function toast(text, tone) {
  const node = el('div', { class: 'toast', 'data-tone': tone, text });
  $('toasts').append(node);
  setTimeout(() => node.remove(), tone === 'error' ? 8000 : 4000);
}

const uptime = (s) => s == null ? '—' : s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
const memory = (n) => n == null ? '—' : n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20)} MB`;
const urlFor = (port, host = 'localhost') => `http://${host}:${port}/`;
const query = () => $('search').value.trim().toLowerCase();
const matches = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q);

// ---------- dialog ----------

function openDialog({ title, text, ok, variant, input }) {
  const dialog = $('dialog');
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text || '';
  $('dialog-text').hidden = !text;
  $('dialog-field').hidden = !input;
  if (input) {
    $('dialog-label').textContent = input.label;
    $('dialog-input').value = input.value || '';
  }
  const okBtn = $('dialog-ok');
  okBtn.textContent = ok;
  okBtn.dataset.variant = variant || 'primary';
  dialog.returnValue = '';
  dialog.showModal();
  (input ? $('dialog-input') : okBtn).focus();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      if (dialog.returnValue !== 'ok') return resolve(input ? null : false);
      resolve(input ? $('dialog-input').value : true);
    }, { once: true });
  });
}

// ---------- tabs ----------

const TABS = ['projects', 'ports', 'network'];

function selectTab(name, focus = false) {
  state.tab = name;
  for (const t of TABS) {
    const tab = $(`tab-${t}`);
    tab.setAttribute('aria-selected', String(t === name));
    tab.tabIndex = t === name ? 0 : -1;
    $(`panel-${t}`).hidden = t !== name;
  }
  if (focus) $(`tab-${name}`).focus();
  $('search').placeholder = { projects: 'Search projects…', ports: 'Search ports, processes…', network: 'Search hosts…' }[name];
  history.replaceState(null, '', `#${name}`);
  render();
}

for (const t of TABS) $(`tab-${t}`).addEventListener('click', () => selectTab(t));
window.addEventListener('hashchange', () => {
  const name = location.hash.slice(1);
  if (TABS.includes(name) && name !== state.tab) selectTab(name);
});
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  const i = TABS.indexOf(state.tab);
  if (e.key === 'ArrowRight') selectTab(TABS[(i + 1) % TABS.length], true);
  else if (e.key === 'ArrowLeft') selectTab(TABS[(i + TABS.length - 1) % TABS.length], true);
  else return;
  e.preventDefault();
});

// ---------- projects ----------

function renderProjects() {
  const view = $('projects-view');
  const total = state.projects?.length;
  $('count-projects').textContent = total ? String(total) : '';
  if (state.projectsError && !state.projects) {
    return view.replaceChildren(emptyState({ iconName: 'alert', tone: 'error', title: 'Can’t Load Projects', text: state.projectsError, action: button('Try Again', refreshAll) }));
  }
  if (!state.projects) return view.replaceChildren(el('div', { class: 'card card-body', 'aria-busy': 'true' }, el('div', { class: 'skeleton' }), el('span', { class: 'sr-only', text: 'Loading projects' })));
  if (total === 0) {
    return view.replaceChildren(emptyState({
      iconName: 'folder', title: 'No Projects Yet',
      text: 'Paste a project folder above, or a folder that contains several projects and choose Find Projects.',
      action: button('Add Project', () => $('add-path').focus(), { variant: 'primary' }),
    }));
  }
  const q = query();
  const list = state.projects.filter((p) => matches(q, p.name, p.path, Object.keys(p.scripts).join(' ')));
  if (list.length === 0) {
    return view.replaceChildren(emptyState({ iconName: 'search', title: 'No Projects Match', text: `Nothing matches “${$('search').value.trim()}”.`, action: button('Clear Search', clearSearch) }));
  }
  view.replaceChildren(el('ul', { class: 'projects' }, list.map(projectCard)));
}

function projectCard(p) {
  const runs = new Map(p.runs.map((r) => [r.script, r]));
  const running = p.runs.filter((r) => r.status === 'running');
  const ports = (state.ports || []).filter((x) => x.run?.projectId === p.id).map((x) => x.port);
  const status = running.length ? badge(running.length > 1 ? `${running.length} Running` : 'Running', 'green', true)
    : p.exists === false ? badge('Missing', 'red') : badge('Stopped', 'gray');

  const scripts = Object.entries(p.scripts).map(([name, cmd]) => {
    const r = runs.get(name);
    const isRunning = r?.status === 'running';
    const exitText = r && !isRunning ? (r.stopped ? 'Stopped' : r.exitCode === 0 ? 'Exited' : `Exited ${r.exitCode ?? ''}`.trim()) : '';
    return el('li', { class: 'script' },
      el('code', { text: name }),
      el('span', { class: 'script-cmd', text: cmd, title: cmd }),
      el('span', { class: 'small' }, isRunning ? badge('Running', 'green', true) : exitText && badge(exitText, r.stopped || r.exitCode === 0 || r.exitCode == null ? 'gray' : 'red')),
      el('span', { class: 'row' },
        r && button('Output', () => showLogs(p, name), { variant: 'tertiary', size: 'small', label: `Show output of ${name} in ${p.name}` }),
        isRunning ? button('Stop', () => stopScript(p, name), { size: 'small', label: `Stop ${name} in ${p.name}` })
          : button('Run', () => runScript(p, name), { size: 'small', label: `Run ${name} in ${p.name}` })));
  });

  const installRun = runs.get('install');
  return el('li', { class: 'card card-body' },
    el('div', { class: 'project-head' },
      el('div', {},
        el('div', { class: 'project-title' }, el('h3', { text: p.name }), status,
          ports.map((port) => el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}`, 'aria-label': `Open ${p.name} on port ${port}` }))),
        el('div', { class: 'project-path', text: `${p.path}${p.pm ? ` · ${p.pm}` : ''}` })),
      el('div', { class: 'row' },
        installRun && button('Install Output', () => showLogs(p, 'install'), { variant: 'tertiary', size: 'small' }),
        button('Remove', () => removeProject(p), { variant: 'tertiary', size: 'small', label: `Remove ${p.name} from LocalHub` }))),
    p.needsInstall && el('div', { class: 'note gap-top' },
      el('span', { text: `Install needed: ${p.needsInstall}.` }),
      installRun?.status === 'running' ? badge('Installing', 'amber', true)
        : button(`Run ${p.pm} install`, () => runScript(p, 'install'), { size: 'small' })),
    Object.keys(p.scripts).length
      ? el('ul', { class: 'scripts' }, scripts)
      : el('p', { class: 'muted small', text: 'No scripts in package.json.' }));
}

async function runScript(p, script, force = false) {
  try {
    await api('POST', '/api/run', { id: p.id, script, force });
    toast(`Started ${script} in ${p.name}`);
    showLogs(p, script);
  } catch (err) {
    if (err.status === 409 && err.data.conflict) {
      const c = err.data.conflict;
      const owner = `${c.name || 'A process'} (PID ${c.pid}${c.source === 'orphan' ? ', orphaned' : ''}${c.project ? `, ${c.project.name}` : ''})`;
      const ok = await openDialog({
        title: `Port ${c.port} Is in Use`,
        text: `${owner} is listening on port ${c.port}, the port ${p.name} used last time. Stop it and its child processes, then start ${script}?`,
        ok: 'Stop and Start', variant: 'error',
      });
      if (ok) return runScript(p, script, true);
    } else toast(`Could not start ${script}: ${err.message}`, 'error');
  }
  refreshAll();
}

async function stopScript(p, script) {
  try {
    await api('POST', '/api/stop', { id: p.id, script });
    toast(`Stopped ${script} in ${p.name}`);
  } catch (err) {
    toast(`Could not stop ${script}: ${err.message}`, 'error');
  }
  refreshAll();
}

async function removeProject(p) {
  const ok = await openDialog({ title: `Remove ${p.name}?`, text: 'LocalHub forgets this project. No files are deleted.', ok: 'Remove Project', variant: 'error' });
  if (!ok) return;
  try {
    await api('POST', '/api/projects/remove', { id: p.id });
    toast(`Removed ${p.name}`);
  } catch (err) {
    toast(err.message, 'error');
  }
  loadProjects();
}

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = $('add-path').value;
  const btn = e.submitter;
  btn?.setAttribute('aria-busy', 'true');
  try {
    if (btn?.value === 'scan') {
      const { found, root } = await api('POST', '/api/projects/scan', { root: value });
      renderScan(found, root);
    } else {
      const { projects } = await api('POST', '/api/projects', { path: value });
      $('add-path').value = '';
      toast(`Added ${projects[0].name}`);
      loadProjects();
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn?.removeAttribute('aria-busy');
  }
});

function renderScan(found, root) {
  const box = $('scan-results');
  box.hidden = false;
  if (found.length === 0) {
    return box.replaceChildren(el('div', { class: 'row' }, el('span', { class: 'muted', text: `No package.json found in ${root} (two levels deep).` }), button('Close', () => { box.hidden = true; }, { variant: 'tertiary', size: 'small' })));
  }
  const items = found.map((f) => el('li', {}, el('label', { class: 'check' },
    el('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
    el('span', {}, el('strong', { text: f.name }), ' ', el('span', { class: 'mono small muted', text: f.path + (f.added ? ' — already added' : '') })))));
  box.replaceChildren(
    el('h3', { text: `${found.length} Project${found.length === 1 ? '' : 's'} Found` }),
    el('ul', { class: 'scan-list' }, items),
    el('div', { class: 'row gap-top' },
      button('Add Selected', async () => {
        const paths = [...box.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value);
        if (paths.length) {
          try {
            await api('POST', '/api/projects', { paths });
            toast(`Added ${paths.length} project${paths.length === 1 ? '' : 's'}`);
          } catch (err) {
            toast(err.message, 'error');
          }
        }
        box.hidden = true;
        loadProjects();
      }, { variant: 'primary' }),
      button('Cancel', () => { box.hidden = true; }, { variant: 'tertiary' })));
}

// ---------- logs (server-sent events, ANSI colors) ----------

const ANSI_CLASS = { 1: 'ansi-bold', 31: 'ansi-red', 91: 'ansi-red', 32: 'ansi-green', 92: 'ansi-green', 33: 'ansi-yellow', 93: 'ansi-yellow', 34: 'ansi-blue', 94: 'ansi-blue', 36: 'ansi-blue', 96: 'ansi-blue', 90: 'ansi-gray', 2: 'ansi-gray' };

function logLine(line) {
  const div = el('div', { class: `log-${line.stream}` });
  let classes = [];
  for (const [i, part] of line.text.split(/\x1b\[([0-9;]*)m/).entries()) {
    if (i % 2 === 1) {
      for (const code of part.split(';').map(Number)) {
        if (code === 0 || part === '') classes = [];
        else if (code === 39) classes = classes.filter((c) => c === 'ansi-bold'); // default color
        else if (code === 22) classes = classes.filter((c) => c !== 'ansi-bold' && c !== 'ansi-gray'); // normal intensity
        else if (ANSI_CLASS[code]) classes.push(ANSI_CLASS[code]);
      }
    } else if (part) div.append(classes.length ? el('span', { class: classes.join(' '), text: part }) : part);
  }
  return div;
}

async function showLogs(p, script) {
  state.openLog = { id: p.id, script };
  $('logs').hidden = false;
  $('logs-title').textContent = `Output: ${p.name} › ${script}`;
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('logs').scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  try {
    const { lines } = await api('GET', `/api/logs?id=${encodeURIComponent(p.id)}&script=${encodeURIComponent(script)}`);
    $('logs-body').replaceChildren(...lines.map(logLine));
  } catch (err) {
    $('logs-body').replaceChildren(el('div', { class: 'log-err', text: `Could not load output: ${err.message}` }));
  }
  $('logs-body').scrollTop = $('logs-body').scrollHeight;
}

function closeLogs() {
  state.openLog = null;
  $('logs').hidden = true;
}

$('logs-clear').addEventListener('click', () => $('logs-body').replaceChildren());
$('logs-close').addEventListener('click', closeLogs);

let events;
function connectEvents() {
  events = new EventSource(`/api/events?token=${token}`);
  events.addEventListener('open', () => { $('connection').replaceChildren(); });
  events.addEventListener('log', (e) => {
    const line = JSON.parse(e.data);
    if (!state.openLog || line.key !== `${state.openLog.id}:${state.openLog.script}`) return;
    const box = $('logs-body');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.append(logLine(line));
    if (atBottom) box.scrollTop = box.scrollHeight;
  });
  events.addEventListener('run', () => refreshAll());
  events.addEventListener('error', () => {
    $('connection').replaceChildren(badge('Offline', 'red', true));
  });
}

// ---------- ports ----------

const SOURCE = {
  localhub: ['LocalHub', 'blue'],
  self: ['LocalHub (self)', 'gray'],
  system: ['System', 'gray'],
  service: ['Service', 'gray'],
  orphan: ['Orphan', 'amber'],
  external: ['External', 'gray'],
};

function renderPorts() {
  const view = $('ports-view');
  const showSystem = $('show-system').checked;
  const all = state.ports;
  const visible = (all || []).filter((p) => showSystem || !['system', 'service'].includes(p.source));
  $('count-ports').textContent = all ? String(visible.length) : '';

  if (state.portsError && !all) {
    return view.replaceChildren(emptyState({ iconName: 'alert', tone: 'error', title: 'Can’t Read Ports', text: state.portsError, action: button('Try Again', refreshAll) }));
  }
  if (!all) {
    const skeletonRows = Array.from({ length: 6 }, () => el('tr', {}, Array.from({ length: 8 }, () => el('td', {}, el('div', { class: 'skeleton' })))));
    return view.replaceChildren(el('div', { class: 'table-wrap', 'aria-busy': 'true' }, el('table', {}, portsHead(), el('tbody', {}, skeletonRows))), el('span', { class: 'sr-only', text: 'Loading ports' }));
  }
  const q = query();
  const rows = visible.filter((p) => matches(q, p.port, p.pid, p.name, p.cmd, p.project?.name, p.label, SOURCE[p.source]?.[0]));
  if (visible.length === 0) {
    return view.replaceChildren(emptyState({ iconName: 'wifi', title: 'No Listening Ports', text: 'Start a project or a dev server and it shows up here.', action: button('Refresh', refreshAll) }));
  }
  if (rows.length === 0) {
    return view.replaceChildren(emptyState({ iconName: 'search', title: 'No Ports Match', text: `Nothing matches “${$('search').value.trim()}”.`, action: button('Clear Search', clearSearch) }));
  }
  view.replaceChildren(el('div', { class: 'table-wrap' }, el('table', {},
    el('caption', { class: 'sr-only', text: 'Listening TCP ports' }), portsHead(), el('tbody', {}, rows.map(portRow)))));
}

function portsHead() {
  return el('thead', {}, el('tr', {},
    ['Port', 'Process', 'Source', 'Project', 'Uptime', 'Memory', 'HTTP'].map((h, i) => el('th', { scope: 'col', class: i === 4 || i === 5 ? 'num' : null, text: h })),
    el('th', { scope: 'col' }, el('span', { class: 'sr-only', text: 'Actions' }))));
}

function portRow(p) {
  const [srcText, srcTone] = SOURCE[p.source] || [p.source, 'gray'];
  const health = state.health.get(p.port);
  const project = [p.label, p.project?.name].filter(Boolean).join(' · ');
  return el('tr', {},
    el('td', { class: 'port', text: String(p.port) }),
    el('td', { title: p.cmd || '' }, el('span', { text: p.name || 'Unknown' }), ' ', el('span', { class: 'pid', text: p.pid ?? '' })),
    el('td', {}, badge(srcText, srcTone)),
    el('td', { title: p.project?.path || '', text: project || '—' }),
    el('td', { class: 'num' }, uptime(p.uptime), p.stale && el('span', { class: 'small' }, ' · ', badge('Stale', 'amber'))),
    el('td', { class: 'num', text: memory(p.memory) }),
    el('td', {}, health ? healthBadge(health) : button('Check', () => check(p), { variant: 'tertiary', size: 'small', label: `Check HTTP on port ${p.port}` })),
    el('td', { class: 'actions' }, el('div', { class: 'row' },
      button('Open', () => window.open(urlFor(p.port), '_blank', 'noreferrer'), { variant: 'tertiary', size: 'small', label: `Open port ${p.port} in the browser` }),
      button('Copy', () => copyUrl(p.port), { variant: 'tertiary', size: 'small', label: `Copy URL of port ${p.port}` }),
      button('Label', () => labelPort(p), { variant: 'tertiary', size: 'small', label: `Label port ${p.port}` }),
      p.protected ? el('span', { class: 'small muted', title: p.protected, text: 'Protected' })
        : button('Stop', () => killPort(p), { size: 'small', label: `Stop ${p.name || 'process'} on port ${p.port}` }))));
}

function healthBadge(h) {
  if (h.pending) return badge('Checking…', 'gray');
  if (h.ok) return badge(`${h.status} · ${h.ms} ms`, h.status < 500 ? 'green' : 'amber', true);
  return badge(h.error.replace(/ \(timeout\)/, ''), h.error.startsWith('not an HTTP') ? 'gray' : 'red');
}

async function check(p) {
  state.health.set(p.port, { pending: true });
  renderPorts();
  try {
    state.health.set(p.port, await api('GET', `/api/check?port=${p.port}`));
  } catch (err) {
    state.health.set(p.port, { ok: false, error: err.message });
  }
  renderPorts();
}

async function copyUrl(port) {
  try {
    await navigator.clipboard.writeText(urlFor(port));
    toast(`Copied ${urlFor(port)}`);
  } catch {
    toast('Clipboard is not available', 'error');
  }
}

async function labelPort(p) {
  const value = await openDialog({ title: `Label Port ${p.port}`, ok: 'Save Label', input: { label: 'Label (leave empty to remove)', value: p.label || '' } });
  if (value === null) return;
  try {
    await api('POST', '/api/labels', { port: p.port, label: value });
  } catch (err) {
    toast(err.message, 'error');
  }
  loadPorts();
}

async function killPort(p) {
  const who = `${p.name || 'Unknown process'} (PID ${p.pid})${p.project ? ` from ${p.project.name}` : ''}`;
  const ok = await openDialog({
    title: `Stop Process on Port ${p.port}?`,
    text: `${who} and all of its child processes will be stopped. Unsaved work in that process is lost.`,
    ok: 'Stop Process', variant: 'error',
  });
  if (!ok) return;
  try {
    const r = await api('POST', '/api/kill', { port: p.port, pid: p.pid });
    toast(`Stopped PID ${p.pid}${r.tree.length > 1 ? ` and ${r.tree.length - 1} child process${r.tree.length > 2 ? 'es' : ''}` : ''}`);
  } catch (err) {
    toast(`Could not stop PID ${p.pid}: ${err.message}`, 'error');
  }
  state.health.delete(p.port);
  refreshAll();
}

$('show-system').addEventListener('change', renderPorts);

// ---------- network ----------

function renderNetwork() {
  const view = $('network-view');
  const r = state.network;
  if (state.scanning) return view.replaceChildren(el('p', { class: 'muted', 'aria-busy': 'true', text: 'Scanning… this can take up to a minute.' }));
  if (!r) return view.replaceChildren();
  if (r.error) return view.replaceChildren(emptyState({ iconName: 'alert', tone: 'error', title: 'Scan Failed', text: r.error }));
  const q = query();
  const hosts = r.hosts.filter((h) => matches(q, h.host, h.hostname, h.ports.join(' ')));
  if (r.hosts.length === 0) {
    return view.replaceChildren(emptyState({ iconName: 'wifi', title: 'No Dev Servers Found', text: `No open dev ports in ${r.cidr}. Servers that bind to 127.0.0.1 are not reachable from the network.` }));
  }
  view.replaceChildren(
    el('p', { class: 'muted small', text: `${r.hosts.length} host${r.hosts.length === 1 ? '' : 's'} in ${r.cidr}, ${(r.ms / 1000).toFixed(1)} s` }),
    el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Address' }), el('th', { scope: 'col', text: 'Name' }), el('th', { scope: 'col', text: 'Open Ports' }))),
      el('tbody', {}, hosts.map((h) => el('tr', {},
        el('td', { class: 'mono', text: h.host }),
        el('td', { text: h.hostname || '—' }),
        el('td', {}, el('span', { class: 'row' }, h.ports.map((port) => el('a', { class: 'port-link', href: urlFor(port, h.host), target: '_blank', rel: 'noreferrer', text: String(port) }))))))))));
}

$('scan-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.scanning) return;
  state.scanning = true;
  $('scan-button').setAttribute('aria-busy', 'true');
  renderNetwork();
  try {
    state.network = await api('POST', '/api/scan', { cidr: $('cidr').value.trim() || undefined });
  } catch (err) {
    state.network = { error: err.message };
  }
  state.scanning = false;
  $('scan-button').removeAttribute('aria-busy');
  renderNetwork();
});

api('GET', '/api/network').then(({ networks }) => { if (networks[0] && !$('cidr').value) $('cidr').value = networks[0].cidr; }).catch(() => {});

// ---------- loading ----------

async function loadProjects() {
  try {
    ({ projects: state.projects } = await api('GET', '/api/projects'));
    state.projectsError = null;
  } catch (err) {
    state.projectsError = err.message;
  }
  render();
}

async function loadPorts() {
  try {
    ({ ports: state.ports } = await api('GET', '/api/ports'));
    state.portsError = null;
    $('ports-updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (err) {
    state.portsError = err.message;
    if (state.ports) toast(`Could not refresh ports: ${err.message}`, 'error');
  }
  render();
}

// Projects show their ports and both tabs show counts, so every panel is redrawn on any data
// change (hidden ones included; the data is small).
function render() {
  renderProjects();
  renderPorts();
  renderNetwork();
}

// A refresh requested while one is running (e.g. right after stopping a script) runs again
// afterwards, so the UI never settles on data read before the change.
let refreshing = null;
let refreshAgain = false;
function refreshAll() {
  if (refreshing) {
    refreshAgain = true;
    return refreshing;
  }
  refreshing = Promise.all([loadPorts(), loadProjects()]).finally(() => {
    refreshing = null;
    if (refreshAgain) {
      refreshAgain = false;
      refreshAll();
    }
  });
  return refreshing;
}

function clearSearch() {
  $('search').value = '';
  render();
}

$('search').addEventListener('input', render);
$('refresh').addEventListener('click', refreshAll);

// ---------- theme ----------

const themeSelect = $('theme');
themeSelect.value = document.documentElement.dataset.theme || 'auto';
themeSelect.addEventListener('change', () => {
  const v = themeSelect.value;
  if (v === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
  try { v === 'auto' ? localStorage.removeItem('localhub-theme') : localStorage.setItem('localhub-theme', v); } catch { /* ignore */ }
});

// ---------- keyboard: / search, r refresh, Esc close ----------

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || $('dialog').open) return;
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape') {
    if (typing && e.target.id === 'search' && e.target.value) { clearSearch(); return; }
    if (typing) { e.target.blur(); return; }
    if (state.openLog) closeLogs();
    return;
  }
  if (typing) return;
  if (e.key === '/') {
    e.preventDefault();
    $('search').focus();
  } else if (e.key === 'r' || e.key === 'R') {
    refreshAll();
    toast('Refreshed');
  }
});

// ---------- start ----------

const initial = location.hash.slice(1);
selectTab(TABS.includes(initial) ? initial : 'projects');
refreshAll();
connectEvents();
setInterval(() => { if (!document.hidden && !$('dialog').open) refreshAll(); }, 5000);
