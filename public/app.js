'use strict';
/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */

const token = document.querySelector('meta[name="localhub-token"]').content;
const $ = (id) => document.getElementById(id);

const PAGES = ['overview', 'projects', 'ports', 'network', 'settings'];
const PAGE_ICONS = { overview: 'grid', projects: 'folder', ports: 'plug', network: 'wifi', settings: 'gear' };
const MAIN_SCRIPTS = ['dev', 'start', 'serve', 'preview'];

const state = {
  page: 'overview',
  projects: null, // null = not loaded yet
  ports: null,
  projectsError: null,
  portsError: null,
  system: null,
  activity: [],
  updatedAt: null,
  connected: true,
  health: new Map(), // port -> health result
  network: null,
  networks: [],
  scanning: false,
  projectFilter: 'all',
  portFilter: 'all',
  sort: { key: 'port', dir: 1 },
  selected: new Set(), // "port/pid"
  detail: null, // "port/pid"
  dock: { tabs: [], active: null, filter: '', follow: true },
  logs: new Map(), // "projectId:script" -> lines
};

// ---------- preferences (localStorage) ----------

const PREF_DEFAULTS = { refresh: 5, confirm: true, collapsed: false, projectView: 'grid', dockHeight: 320, dockMinimized: false, showSystem: false };
const prefs = (() => {
  try {
    return { ...PREF_DEFAULTS, ...JSON.parse(localStorage.getItem('localhub-prefs') || '{}') };
  } catch {
    return { ...PREF_DEFAULTS };
  }
})();
function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem('localhub-prefs', JSON.stringify(prefs)); } catch { /* ignore */ }
}

// ---------- helpers ----------

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-LocalHub-Token': token } : { 'X-LocalHub-Token': token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || t('error.request', { status: res.status })), { status: res.status, data });
  return data;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else if (k === 'spellcheck') node.setAttribute(k, v);
    else if (k in node && !k.includes('-')) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}

// Static icon markup (never contains user data). 24x24, 1.5 stroke.
const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  grid: P('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  folder: P('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  folderOpen: P('<path d="M3 17V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1"/><path d="M3 17l2.4-6.4A1 1 0 0 1 6.3 10H21l-2.6 7.4a1 1 0 0 1-.9.6H4a1 1 0 0 1-1-1z"/>'),
  plug: P('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'),
  wifi: P('<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  search: P('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'),
  alert: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>'),
  star: P('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>'),
  starFill: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>',
  play: P('<path d="M7 5v14l11-7z"/>'),
  stop: P('<rect x="6" y="6" width="12" height="12" rx="1.5"/>'),
  restart: P('<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>'),
  terminal: P('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>'),
  external: P('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  copy: P('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  tag: P('<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.2"/>'),
  x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevronLeft: P('<path d="m15 6-6 6 6 6"/>'),
  chevronUp: P('<path d="m6 15 6-6 6 6"/>'),
  chevronDown: P('<path d="m6 9 6 6 6-6"/>'),
  arrowUp: P('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  menu: P('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  sun: P('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: P('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  monitor: P('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  trash: P('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  refresh: P('<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>'),
  list: P('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'),
  command: P('<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>'),
  broom: P('<path d="M14 4l6 6M9.5 8.5l6 6M4 20l5.5-11.5 6 6z"/>'),
  minimize: P('<path d="M5 12h14"/>'),
  follow: P('<path d="M12 5v14M6 13l6 6 6-6"/>'),
};
const icon = (name) => { const s = el('span'); s.innerHTML = ICONS[name]; return s.firstChild; };

function button(text, onClick, { variant, size = 'small', label, title, iconName, disabled } = {}) {
  return el('button', { type: 'button', class: 'btn', 'data-variant': variant, 'data-size': size, 'aria-label': label, title, disabled, on: { click: onClick } }, iconName && icon(iconName), text);
}

function iconButton(iconName, label, onClick, { pressed, tone } = {}) {
  return el('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, 'aria-pressed': pressed == null ? null : String(pressed), 'data-tone': tone, on: { click: onClick } }, icon(iconName));
}

// Color never carries meaning alone: every badge and dot sits next to text.
const badge = (text, tone, cls) => el('span', { class: `badge${cls ? ` ${cls}` : ''}`, 'data-tone': tone, text });
const dot = (tone) => el('span', { class: 'dot', 'data-tone': tone, 'aria-hidden': 'true' });

function segmented(label, options, value, onChange) {
  return el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    options.map((o) => el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(o.value === value), title: o.title,
      on: { click: () => onChange(o.value) },
    }, o.iconName && icon(o.iconName), o.text, o.count != null && el('span', { class: 'seg-count', text: fmtNum(o.count) }))));
}

function emptyState({ iconName, title, text, action, tone }) {
  return el('div', { class: 'empty', 'data-tone': tone },
    el('div', { class: 'empty-icon' }, icon(iconName)),
    el('h3', { text: title }),
    text && el('p', { text }),
    action);
}

function pageHead(title, lede, ...tools) {
  return el('div', { class: 'page-head' },
    el('div', {}, el('h2', { text: title }), lede && el('p', { class: 'lede', text: lede })),
    tools.length ? el('div', { class: 'row' }, tools) : null);
}

function toast(text, tone) {
  const node = el('div', { class: 'toast', 'data-tone': tone, text });
  $('toasts').append(node);
  setTimeout(() => node.remove(), tone === 'error' ? 8000 : 4000);
}

// Re-renders `container` with fn() and puts keyboard focus back on the matching control, so
// the periodic refresh never steals focus from a keyboard user.
const focusSig = (n) => `${n.tagName}|${n.id || n.getAttribute('aria-label') || n.textContent.trim()}`;
function keepFocus(container, fn) {
  const a = document.activeElement;
  const sig = a && a !== container && container.contains(a) ? focusSig(a) : null;
  fn();
  if (sig && !container.contains(document.activeElement)) [...container.querySelectorAll(a.tagName)].find((n) => focusSig(n) === sig)?.focus();
}

// Builds a page's fixed part (heading, forms) once per language, so typing in its inputs
// survives refreshes; only the part in `bodyId` is rebuilt.
function pageShell(page, bodyId, build) {
  if (page.dataset.lang !== i18n.lang) {
    page.replaceChildren(...build().filter(Boolean), el('div', { id: bodyId }));
    page.dataset.lang = i18n.lang;
  }
  return $(bodyId);
}

const urlFor = (port, host = 'localhost') => `http://${host}:${port}/`;
const query = () => $('search').value.trim().toLowerCase();
const matches = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q);
const portKey = (p) => `${p.port}/${p.pid}`;
const runKey = (id, script) => `${id}:${script}`;
const projectById = (id) => state.projects?.find((p) => p.id === id);
const runningRuns = () => (state.projects || []).flatMap((p) => p.runs.filter((r) => r.status === 'running').map((r) => ({ project: p, run: r })));
const projectPorts = (id) => (state.ports || []).filter((x) => x.run?.projectId === id).map((x) => x.port).filter((v, i, a) => a.indexOf(v) === i);
const isSystem = (p) => ['system', 'service', 'self'].includes(p.source);

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('toast.copied', { text }));
  } catch {
    toast(t('toast.noClipboard'), 'error');
  }
}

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
  $('dialog-cancel').textContent = t('action.cancel');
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

// Confirmation that the user can turn off in Settings.
const confirmStop = (opts) => (prefs.confirm ? openDialog({ variant: 'error', ...opts }) : Promise.resolve(true));

// ---------- navigation ----------

function selectPage(name, { focus = false } = {}) {
  if (!PAGES.includes(name)) name = 'overview';
  state.page = name;
  for (const p of PAGES) $(`page-${p}`).hidden = p !== name;
  if (name !== 'ports') closeDrawer();
  history.replaceState(null, '', `#${name}`);
  $('app').dataset.menu = 'closed';
  $('scrim').hidden = true;
  $('main').scrollTop = 0;
  renderChrome();
  render();
  if (focus) $('main').focus();
}

window.addEventListener('hashchange', () => {
  const name = location.hash.slice(1);
  if (PAGES.includes(name) && name !== state.page) selectPage(name);
});

function renderNav() {
  const running = runningRuns().length;
  const ports = (state.ports || []).filter((p) => !isSystem(p));
  const orphans = ports.filter((p) => p.source === 'orphan').length;
  const counts = { projects: state.projects?.length, ports: state.ports ? ports.length : null };
  $('nav').replaceChildren(...PAGES.map((p, i) => el('button', {
    type: 'button', class: 'nav-item', 'aria-current': p === state.page ? 'page' : null,
    title: prefs.collapsed ? t(`nav.${p}`) : null,
    on: { click: () => selectPage(p, { focus: true }) },
  },
  icon(PAGE_ICONS[p]),
  el('span', { class: 'nav-label', text: t(`nav.${p}`) }),
  p === 'projects' && running > 0 && el('span', { class: 'dot', 'data-tone': 'green', title: t('nav.runningCount', { count: running }) }),
  p === 'ports' && orphans > 0 && el('span', { class: 'nav-alert', title: t('nav.orphanCount', { count: orphans }) }),
  counts[p] != null && el('span', { class: 'nav-count', text: fmtNum(counts[p]) }),
  el('kbd', { class: 'nav-key', 'aria-hidden': 'true', text: String(i + 1) }))));
}

function renderMeters() {
  const s = state.system;
  const meter = (label, pct, value) => {
    const level = pct == null ? null : pct >= 90 ? 'critical' : pct >= 75 ? 'high' : null;
    const bar = el('span');
    bar.style.width = `${pct ?? 0}%`;
    return el('div', { class: 'meter', 'data-level': level, role: 'meter', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': pct == null ? null : String(pct) },
      el('span', { text: label }), el('span', { class: 'meter-value', text: value }), el('div', { class: 'meter-bar' }, bar));
  };
  if (!s) return $('meters-body').replaceChildren(meter(t('system.cpu'), null, '—'), meter(t('system.memory'), null, '—'), meter(t('system.disk'), null, '—'));
  const mem = s.memory.total - s.memory.free;
  const disk = s.disk && s.disk.total - s.disk.free;
  $('meters-body').replaceChildren(
    meter(t('system.cpu'), s.cpu, s.cpu == null ? '—' : fmtNum(s.cpu / 100, { style: 'percent' })),
    meter(t('system.memory'), Math.round((mem / s.memory.total) * 100), `${fmtBytes(mem)} / ${fmtBytes(s.memory.total)}`),
    s.disk && meter(t('system.disk'), Math.round((disk / s.disk.total) * 100), `${fmtBytes(disk)} / ${fmtBytes(s.disk.total)}`),
    el('div', { class: 'meter-host mono', title: s.hostname, text: s.hostname }),
  );
}

function renderChrome() {
  $('page-title').textContent = t(`nav.${state.page}`);
  const searchable = ['projects', 'ports', 'network'].includes(state.page);
  $('search-box').hidden = !searchable;
  $('search').placeholder = searchable ? t(`search.${state.page}`) : '';
  $('updated').textContent = state.updatedAt ? t('status.updated', { time: fmtTime(state.updatedAt) }) : '';
  $('connection').replaceChildren(dot(state.connected ? 'green' : 'red'), el('span', { class: 'connection-text', text: t(state.connected ? 'status.connected' : 'status.offline') }));
  $('connection').title = t(state.connected ? 'status.connected' : 'status.offline');
  renderNav();
  renderMeters();
}

// ---------- overview ----------

function renderOverview() {
  const page = $('page-overview');
  const runs = runningRuns();
  const ports = (state.ports || []).filter((p) => !isSystem(p));
  const orphans = ports.filter((p) => p.source === 'orphan' && !p.protected);
  const stale = ports.filter((p) => p.stale);
  const fromHub = ports.filter((p) => p.source === 'localhub').length;
  const projectCount = new Set(runs.map((r) => r.project.id)).size;
  const loaded = state.projects && state.ports;
  const num = (n) => (loaded ? fmtNum(n) : '—');

  const stat = (labelKey, value, sub, tone, go) => el('button', { type: 'button', class: 'stat', 'data-tone': tone, on: { click: go } },
    el('span', { class: 'stat-label', text: t(labelKey) }),
    el('span', { class: 'stat-value', text: value }),
    el('span', { class: 'stat-sub', text: sub }));

  const runningList = runs.length
    ? el('ul', { class: 'list' }, runs.map(({ project: p, run: r }) => {
      const pp = projectPorts(p.id);
      return el('li', {},
        dot('green'),
        el('div', { class: 'list-main' },
          el('div', { class: 'list-title' }, el('span', { text: p.name }), el('code', { class: 'muted small', text: r.script })),
          el('div', { class: 'list-sub' }, t('overview.runningFor', { time: fmtDuration(Math.round((Date.now() - r.startedAt) / 1000)) }), pp.length ? ' · ' : '',
            pp.map((port, i) => [i ? ', ' : '', el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}` })]))),
        el('div', { class: 'row nowrap' },
          iconButton('terminal', t('action.outputOf', { script: r.script, project: p.name }), () => openLog(p.id, r.script)),
          iconButton('restart', t('action.restartScript', { script: r.script, project: p.name }), () => restartScript(p, r.script)),
          iconButton('stop', t('action.stopScript', { script: r.script, project: p.name }), () => stopScript(p, r.script), { tone: 'danger' })));
    }))
    : el('p', { class: 'list-empty', text: t('overview.nothingRunning') });

  const feed = state.activity.slice(-30).reverse();
  const activityList = feed.length
    ? el('ul', { class: 'list feed' }, feed.map((e) => el('li', {},
      dot(activityTone(e)),
      el('span', { class: 'grow', text: activityText(e) }),
      el('time', { datetime: new Date(e.t).toISOString(), title: new Date(e.t).toLocaleString(i18n.lang), text: fmtRelative(e.t) }))))
    : el('p', { class: 'list-empty', text: t('overview.noActivity') });

  keepFocus(page, () => page.replaceChildren(
    pageHead(t('overview.title'), t('overview.lede')),
    el('div', { class: 'stats' },
      stat('overview.running', num(runs.length), t('overview.runningSub', { count: projectCount }), runs.length ? 'green' : null, () => { state.projectFilter = 'running'; selectPage('projects'); }),
      stat('overview.ports', num(ports.length), t('overview.portsSub', { count: fromHub }), null, () => { state.portFilter = 'all'; selectPage('ports'); }),
      stat('overview.orphans', num(orphans.length), t('overview.orphansSub'), orphans.length ? 'amber' : null, () => { state.portFilter = 'orphan'; selectPage('ports'); }),
      stat('overview.stale', num(stale.length), t('overview.staleSub'), stale.length ? 'amber' : null, () => { state.portFilter = 'stale'; selectPage('ports'); })),
    el('div', { class: 'actions-bar' },
      button(t('overview.stopAll', { count: runs.length }), stopAllScripts, { iconName: 'stop', disabled: !runs.length }),
      button(t('overview.cleanOrphans', { count: orphans.length }), () => killMany(orphans, 'orphans'), { iconName: 'broom', disabled: !orphans.length }),
      button(t('projects.add'), () => { selectPage('projects'); $('add-path')?.focus(); }, { iconName: 'plus' }),
      button(t('network.scan'), () => selectPage('network'), { iconName: 'wifi' })),
    el('div', { class: 'split' },
      el('section', { class: 'card', 'aria-labelledby': 'ov-running' },
        el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-running', text: t('overview.runningNow') }), badge(num(runs.length))),
        state.projects ? runningList : el('p', { class: 'list-empty', text: t('status.loading') })),
      el('section', { class: 'card', 'aria-labelledby': 'ov-activity' },
        el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-activity', text: t('overview.activity') })),
        activityList))));
}

function activityTone(e) {
  if (e.type === 'run') return e.status === 'running' ? 'green' : e.stopped || e.exitCode === 0 ? null : 'red';
  if (e.type === 'kill' || e.type === 'container-stop') return 'amber';
  return 'blue';
}

function activityText(e) {
  const project = e.project || t('common.unknownProject');
  if (e.type === 'run') {
    if (e.status === 'running') return t('activity.started', { script: e.script, project });
    if (e.stopped) return t('activity.stopped', { script: e.script, project });
    if (e.exitCode === 0) return t('activity.exited', { script: e.script, project });
    return t('activity.crashed', { script: e.script, project, code: String(e.exitCode ?? '?') });
  }
  if (e.type === 'kill') return t('activity.killed', { name: e.name || t('common.unknownProcess'), pid: String(e.pid), port: String(e.port) });
  if (e.type === 'container-stop') return t('activity.containerStopped', { name: e.name, port: String(e.port) });
  if (e.type === 'project-add') return t('activity.projectAdded', { project });
  if (e.type === 'project-remove') return t('activity.projectRemoved', { project });
  return e.type;
}

// ---------- projects ----------

function renderProjects() {
  const page = $('page-projects');
  const body = pageShell(page, 'projects-body', () => [
    pageHead(t('projects.title'), t('projects.lede')),
    el('form', { class: 'card card-body form-row', id: 'add-form', autocomplete: 'off', on: { submit: addProjectSubmit } },
      el('div', { class: 'field' },
        el('label', { for: 'add-path', text: t('projects.folder') }),
        el('input', { id: 'add-path', placeholder: t('projects.folderPlaceholder'), required: true, spellcheck: 'false' })),
      el('button', { class: 'btn', 'data-variant': 'primary', type: 'submit', name: 'mode', value: 'add' }, icon('plus'), t('projects.add')),
      el('button', { class: 'btn', type: 'submit', name: 'mode', value: 'scan' }, icon('search'), t('projects.find'))),
    el('div', { id: 'scan-results', class: 'card card-body', hidden: true }),
  ]);
  keepFocus(body, () => body.replaceChildren(projectsBody()));
}

function projectsBody() {
  if (state.projectsError && !state.projects) {
    return emptyState({ iconName: 'alert', tone: 'error', title: t('projects.loadError'), text: state.projectsError, action: button(t('action.retry'), refreshAll) });
  }
  if (!state.projects) return el('div', { class: 'card card-body gap-top', 'aria-busy': 'true' }, el('div', { class: 'skeleton' }), el('span', { class: 'sr-only', text: t('status.loading') }));
  const all = state.projects;
  if (all.length === 0) {
    return el('div', { class: 'gap-top' }, emptyState({
      iconName: 'folder', title: t('projects.emptyTitle'), text: t('projects.emptyText'),
      action: button(t('projects.add'), () => $('add-path').focus(), { variant: 'primary', size: null }),
    }));
  }
  const isRunning = (p) => p.runs.some((r) => r.status === 'running');
  const counts = { all: all.length, running: all.filter(isRunning).length, favorites: all.filter((p) => p.favorite).length };
  const q = query();
  const list = all
    .filter((p) => state.projectFilter === 'all' || (state.projectFilter === 'running' ? isRunning(p) : p.favorite))
    .filter((p) => matches(q, p.name, p.path, Object.keys(p.scripts).join(' ')))
    .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (isRunning(b) ? 1 : 0) - (isRunning(a) ? 1 : 0) || a.name.localeCompare(b.name, i18n.lang));

  const toolbar = el('div', { class: 'toolbar' },
    segmented(t('projects.filter'), ['all', 'running', 'favorites'].map((v) => ({ value: v, text: t(`projects.filter.${v}`), count: counts[v] })),
      state.projectFilter, (v) => { state.projectFilter = v; renderProjects(); }),
    segmented(t('projects.view'), [
      { value: 'grid', iconName: 'grid', text: t('projects.viewGrid') },
      { value: 'list', iconName: 'list', text: t('projects.viewList') },
    ], prefs.projectView, (v) => { setPref('projectView', v); renderProjects(); }));

  let body;
  if (list.length === 0) {
    body = q
      ? emptyState({ iconName: 'search', title: t('search.noMatchTitle'), text: t('search.noMatchText', { query: $('search').value.trim() }), action: button(t('search.clear'), clearSearch) })
      : emptyState({ iconName: 'folder', title: t(`projects.empty.${state.projectFilter}`) });
  } else body = prefs.projectView === 'list' ? projectTable(list) : el('ul', { class: 'projects' }, list.map(projectCard));
  return el('div', {}, toolbar, body);
}

function projectStatus(p) {
  const running = p.runs.filter((r) => r.status === 'running').length;
  if (running) return badge(t('status.runningCount', { count: running }), 'green');
  if (p.exists === false) return badge(t('status.missing'), 'red');
  return badge(t('status.stopped'));
}

function projectCard(p) {
  const runs = new Map(p.runs.map((r) => [r.script, r]));
  const running = p.runs.some((r) => r.status === 'running');
  const ports = projectPorts(p.id);
  const installRun = runs.get('install');

  const scripts = Object.entries(p.scripts).map(([name, cmd]) => {
    const r = runs.get(name);
    const on = r?.status === 'running';
    const exit = r && !on ? (r.stopped ? [t('status.stopped')] : r.exitCode === 0 ? [t('status.exited')] : [t('status.exitedCode', { code: String(r.exitCode ?? '?') }), 'red']) : null;
    return el('li', { class: 'script' },
      el('code', { text: name, title: name }),
      el('span', { class: 'script-cmd', text: cmd, title: cmd }),
      el('span', {}, on ? badge(t('status.running'), 'green') : exit && badge(exit[0], exit[1])),
      el('span', { class: 'script-actions' },
        r && iconButton('terminal', t('action.outputOf', { script: name, project: p.name }), () => openLog(p.id, name)),
        on && iconButton('restart', t('action.restartScript', { script: name, project: p.name }), () => restartScript(p, name)),
        on ? button(t('action.stop'), () => stopScript(p, name), { iconName: 'stop', label: t('action.stopScript', { script: name, project: p.name }) })
          : button(t('action.run'), () => runScript(p, name), { iconName: 'play', label: t('action.runScript', { script: name, project: p.name }) })));
  });

  return el('li', { class: 'card project', 'data-running': String(running) },
    el('div', { class: 'project-head' },
      iconButton(p.favorite ? 'starFill' : 'star', t(p.favorite ? 'projects.unfavorite' : 'projects.favorite', { project: p.name }), () => toggleFavorite(p), { pressed: !!p.favorite }),
      el('div', { class: 'grow' },
        el('div', { class: 'project-title' }, el('h3', { text: p.name }), projectStatus(p),
          ports.map((port) => el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}`, 'aria-label': t('action.openPortOf', { project: p.name, port: String(port) }) }))),
        el('div', { class: 'project-meta' },
          p.pm && badge(p.pm, null, 'mono'),
          !running && p.lastPort && el('span', { class: 'mono', title: t('projects.lastPort'), text: `:${p.lastPort}` }),
          el('span', { class: 'project-path', title: p.path, text: p.path }))),
      el('div', { class: 'row nowrap' },
        installRun && iconButton('terminal', t('projects.installOutput'), () => openLog(p.id, 'install')),
        iconButton('folderOpen', t('projects.openFolder'), () => openFolder(p)),
        iconButton('trash', t('projects.remove', { project: p.name }), () => removeProject(p), { tone: 'danger' }))),
    p.needsInstall && el('div', { class: 'note' },
      el('span', { text: t('projects.installNeeded', { reason: p.needsInstall }) }),
      installRun?.status === 'running' ? badge(t('status.installing'), 'amber')
        : button(t('projects.runInstall', { pm: p.pm }), () => runScript(p, 'install'))),
    Object.keys(p.scripts).length
      ? el('ul', { class: 'scripts' }, scripts)
      : el('p', { class: 'muted small card-body', text: t('projects.noScripts') }));
}

function projectTable(list) {
  return el('div', { class: 'table-wrap' }, el('table', {},
    el('caption', { class: 'sr-only', text: t('projects.title') }),
    el('thead', {}, el('tr', {},
      el('th', { class: 'check' }, el('span', { class: 'sr-only', text: t('projects.favoriteCol') })),
      ['projects.col.name', 'projects.col.status', 'projects.col.ports', 'projects.col.pm', 'projects.col.path'].map((k) => el('th', { scope: 'col', text: t(k) })),
      el('th', {}, el('span', { class: 'sr-only', text: t('common.actions') })))),
    el('tbody', {}, list.map((p) => {
      const main = MAIN_SCRIPTS.find((s) => p.scripts[s]) || Object.keys(p.scripts)[0];
      const r = main && p.runs.find((x) => x.script === main);
      const on = r?.status === 'running';
      return el('tr', {},
        el('td', { class: 'check' }, iconButton(p.favorite ? 'starFill' : 'star', t(p.favorite ? 'projects.unfavorite' : 'projects.favorite', { project: p.name }), () => toggleFavorite(p), { pressed: !!p.favorite })),
        el('td', {}, el('strong', { text: p.name })),
        el('td', {}, projectStatus(p)),
        el('td', {}, el('span', { class: 'row nowrap' }, projectPorts(p.id).map((port) => el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}` })))),
        el('td', { class: 'mono small', text: p.pm || '—' }),
        el('td', { class: 'project-path muted', title: p.path, text: p.path }),
        el('td', { class: 'actions' }, el('div', { class: 'row' },
          r && iconButton('terminal', t('action.outputOf', { script: main, project: p.name }), () => openLog(p.id, main)),
          main && (on ? button(t('action.stopNamed', { script: main }), () => stopScript(p, main), { iconName: 'stop' })
            : button(t('action.runNamed', { script: main }), () => runScript(p, main), { iconName: 'play' })),
          iconButton('folderOpen', t('projects.openFolder'), () => openFolder(p)))));
    }))));
}

async function runScript(p, script, force = false) {
  try {
    await api('POST', '/api/run', { id: p.id, script, force });
    toast(t('toast.started', { script, project: p.name }));
    openLog(p.id, script);
  } catch (err) {
    if (err.status === 409 && err.data.conflict) {
      const c = err.data.conflict;
      const ok = await openDialog({
        title: t('dialog.portBusyTitle', { port: String(c.port) }),
        text: t('dialog.portBusyText', { owner: c.name || t('common.unknownProcess'), pid: String(c.pid), port: String(c.port), project: p.name, script }),
        ok: t('dialog.portBusyOk'), variant: 'error',
      });
      if (ok) return runScript(p, script, true);
    } else toast(t('toast.startFailed', { script, error: err.message }), 'error');
  }
  refreshAll();
}

async function stopScript(p, script, { quiet = false } = {}) {
  try {
    await api('POST', '/api/stop', { id: p.id, script });
    if (!quiet) toast(t('toast.stopped', { script, project: p.name }));
    return true;
  } catch (err) {
    toast(t('toast.stopFailed', { script, error: err.message }), 'error');
    return false;
  } finally {
    if (!quiet) refreshAll();
  }
}

async function restartScript(p, script) {
  if (await stopScript(p, script, { quiet: true })) await runScript(p, script);
}

async function stopAllScripts() {
  const runs = runningRuns();
  if (!runs.length) return;
  const ok = await confirmStop({ title: t('dialog.stopAllTitle', { count: runs.length }), text: t('dialog.stopAllText'), ok: t('dialog.stopAllOk') });
  if (!ok) return;
  const results = await Promise.all(runs.map(({ project, run }) => stopScript(project, run.script, { quiet: true })));
  toast(t('toast.stoppedMany', { count: results.filter(Boolean).length }));
  refreshAll();
}

async function toggleFavorite(p) {
  try {
    await api('POST', '/api/projects/favorite', { id: p.id, favorite: !p.favorite });
    p.favorite = !p.favorite;
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function openFolder(p) {
  try {
    await api('POST', '/api/open', { id: p.id });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function removeProject(p) {
  const ok = await openDialog({ title: t('dialog.removeTitle', { project: p.name }), text: t('dialog.removeText'), ok: t('dialog.removeOk'), variant: 'error' });
  if (!ok) return;
  try {
    await api('POST', '/api/projects/remove', { id: p.id });
    toast(t('toast.removed', { project: p.name }));
    for (const tab of state.dock.tabs.filter((x) => x.id === p.id)) closeLog(tab.key);
  } catch (err) {
    toast(err.message, 'error');
  }
  loadProjects();
}

async function addProjectSubmit(e) {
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
      toast(t('toast.added', { project: projects[0].name }));
      loadProjects();
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn?.removeAttribute('aria-busy');
  }
}

function renderScan(found, root) {
  const box = $('scan-results');
  box.hidden = false;
  const close = () => { box.hidden = true; box.replaceChildren(); };
  if (found.length === 0) {
    return box.replaceChildren(el('div', { class: 'row spread' }, el('span', { class: 'muted', text: t('projects.scanNone', { root }) }), button(t('action.close'), close, { variant: 'tertiary' })));
  }
  const items = found.map((f) => el('li', {}, el('label', { class: 'check' },
    el('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
    el('span', {}, el('strong', { text: f.name }), ' ', el('span', { class: 'mono small muted', text: f.added ? t('projects.scanAdded', { path: f.path }) : f.path })))));
  box.replaceChildren(
    el('h3', { text: t('projects.scanFound', { count: found.length }) }),
    el('ul', { class: 'scan-list' }, items),
    el('div', { class: 'row gap-top' },
      button(t('projects.addSelected'), async () => {
        const paths = [...box.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value);
        if (paths.length) {
          try {
            await api('POST', '/api/projects', { paths });
            toast(t('toast.addedMany', { count: paths.length }));
          } catch (err) {
            toast(err.message, 'error');
          }
        }
        close();
        loadProjects();
      }, { variant: 'primary' }),
      button(t('action.cancel'), close, { variant: 'tertiary' })));
}

// ---------- ports ----------

const SOURCE_TONE = { localhub: 'blue', orphan: 'amber' };
const PORT_FILTERS = {
  all: (p) => prefs.showSystem || !isSystem(p),
  localhub: (p) => p.source === 'localhub',
  external: (p) => p.source === 'external',
  orphan: (p) => p.source === 'orphan',
  exposed: (p) => p.exposed && !isSystem(p),
  stale: (p) => p.stale,
  system: (p) => isSystem(p),
};
const SORTS = {
  port: (p) => p.port,
  process: (p) => (p.name || '').toLowerCase(),
  source: (p) => p.source,
  project: (p) => (p.label || p.project?.name || p.container?.name || '￿').toLowerCase(),
  uptime: (p) => p.uptime ?? -1,
  memory: (p) => p.memory ?? -1,
};

function visiblePorts() {
  const q = query();
  const { key, dir } = state.sort;
  return (state.ports || [])
    .filter(PORT_FILTERS[state.portFilter])
    .filter((p) => matches(q, p.port, p.pid, p.name, p.cmd, p.project?.name, p.label, t(`source.${p.source}`)))
    .sort((a, b) => {
      const x = SORTS[key](a);
      const y = SORTS[key](b);
      return (x < y ? -1 : x > y ? 1 : a.port - b.port) * dir;
    });
}

function renderPorts() {
  const page = $('page-ports');
  const all = state.ports;
  const head = pageHead(t('ports.title'), t('ports.lede'),
    el('label', { class: 'check small' }, el('input', { type: 'checkbox', checked: prefs.showSystem, on: { change: (e) => { setPref('showSystem', e.target.checked); renderPorts(); renderNav(); } } }), t('ports.showSystem')));

  if (state.portsError && !all) {
    return page.replaceChildren(head, emptyState({ iconName: 'alert', tone: 'error', title: t('ports.loadError'), text: state.portsError, action: button(t('action.retry'), refreshAll) }));
  }
  const counts = Object.fromEntries(Object.keys(PORT_FILTERS).map((k) => [k, (all || []).filter(PORT_FILTERS[k]).length]));
  const toolbar = el('div', { class: 'toolbar' },
    segmented(t('ports.filter'), Object.keys(PORT_FILTERS).map((k) => ({ value: k, text: t(`ports.filter.${k}`), count: all ? counts[k] : null })),
      state.portFilter, (v) => { state.portFilter = v; state.selected.clear(); renderPorts(); }));

  if (!all) {
    const rows = Array.from({ length: 6 }, () => el('tr', {}, Array.from({ length: 8 }, () => el('td', {}, el('div', { class: 'skeleton' })))));
    return page.replaceChildren(head, toolbar, el('div', { class: 'table-wrap', 'aria-busy': 'true' }, el('table', {}, portsHead([]), el('tbody', {}, rows))), el('span', { class: 'sr-only', text: t('status.loading') }));
  }

  const rows = visiblePorts();
  // Drop selections that are no longer listed (process gone or filtered out).
  const keys = new Set(rows.map(portKey));
  for (const k of state.selected) if (!keys.has(k)) state.selected.delete(k);

  let body;
  if (rows.length === 0) {
    body = query()
      ? emptyState({ iconName: 'search', title: t('search.noMatchTitle'), text: t('search.noMatchText', { query: $('search').value.trim() }), action: button(t('search.clear'), clearSearch) })
      : emptyState({ iconName: 'plug', title: t(`ports.empty.${state.portFilter}`), text: state.portFilter === 'all' ? t('ports.emptyText') : null });
  } else {
    body = el('div', { class: 'table-wrap' }, el('table', {},
      el('caption', { class: 'sr-only', text: t('ports.caption') }), portsHead(rows), el('tbody', {}, rows.map(portRow))));
  }

  const selected = rows.filter((p) => state.selected.has(portKey(p)));
  const bulk = selected.length > 0 && el('div', { class: 'bulk', role: 'region', 'aria-label': t('ports.bulk') },
    el('strong', { class: 'grow', text: t('ports.selected', { count: selected.length }) }),
    button(t('ports.stopSelected'), () => killMany(selected, 'selected'), { variant: 'error', iconName: 'stop' }),
    button(t('ports.clearSelection'), () => { state.selected.clear(); renderPorts(); }, { variant: 'tertiary' }));

  keepFocus(page, () => page.replaceChildren(...[head, toolbar, bulk, body].filter(Boolean)));
  if (state.detail) renderDrawer();
}

function portsHead(rows) {
  const selectable = rows.filter((p) => !p.protected);
  const allChecked = selectable.length > 0 && selectable.every((p) => state.selected.has(portKey(p)));
  const sortable = (key, cls) => {
    const active = state.sort.key === key;
    return el('th', { scope: 'col', class: cls, 'aria-sort': active ? (state.sort.dir === 1 ? 'ascending' : 'descending') : null },
      el('button', { type: 'button', class: 'sort', on: { click: () => { state.sort = { key, dir: active ? -state.sort.dir : 1 }; renderPorts(); } } }, t(`ports.col.${key}`), icon('arrowUp')));
  };
  return el('thead', {}, el('tr', {},
    el('th', { class: 'check' }, el('input', {
      type: 'checkbox', 'aria-label': t('ports.selectAll'), checked: allChecked, disabled: !selectable.length,
      on: { change: (e) => { for (const p of selectable) e.target.checked ? state.selected.add(portKey(p)) : state.selected.delete(portKey(p)); renderPorts(); } },
    })),
    sortable('port'), sortable('process'), sortable('source'), sortable('project'), sortable('uptime', 'num'), sortable('memory', 'num'),
    el('th', { scope: 'col', text: t('ports.col.http') }),
    el('th', {}, el('span', { class: 'sr-only', text: t('common.actions') }))));
}

function portRow(p) {
  const key = portKey(p);
  const health = state.health.get(p.port);
  const project = [p.label, p.project?.name, p.container && `${p.container.name} (${p.container.image})`].filter(Boolean).join(' · ');
  const stop = (e) => { e.stopPropagation(); killPort(p); };
  return el('tr', {
    'data-clickable': '', 'aria-selected': state.detail === key ? 'true' : null,
    on: { click: (e) => { if (!e.target.closest('button, a, input')) openDrawer(key); } },
  },
  el('td', { class: 'check' }, el('input', {
    type: 'checkbox', 'aria-label': t('ports.selectRow', { port: String(p.port) }), checked: state.selected.has(key), disabled: !!p.protected,
    on: { change: (e) => { e.target.checked ? state.selected.add(key) : state.selected.delete(key); renderPorts(); } },
  })),
  el('td', { class: 'port' }, el('button', { type: 'button', class: 'sort', text: String(p.port), 'aria-label': t('ports.details', { port: String(p.port) }), on: { click: () => openDrawer(key) } })),
  el('td', { title: p.cmd || '' }, el('span', { text: p.name || t('common.unknownProcess') }), ' ', el('span', { class: 'pid', text: p.pid ?? '' })),
  el('td', {}, badge(t(`source.${p.source}`), SOURCE_TONE[p.source]), exposedBadge(p)),
  el('td', { title: p.project?.path || '', text: project || '—' }),
  el('td', { class: 'num' }, fmtDuration(p.uptime), p.stale && el('span', {}, ' ', badge(t('status.stale'), 'amber'))),
  el('td', { class: 'num', text: fmtBytes(p.memory) }),
  el('td', {}, health ? healthBadge(health) : button(t('action.check'), (e) => { e.stopPropagation(); check(p); }, { variant: 'tertiary', label: t('action.checkPort', { port: String(p.port) }) })),
  el('td', { class: 'actions' }, el('div', { class: 'row' },
    iconButton('external', t('action.openPort', { port: String(p.port) }), () => window.open(urlFor(p.port), '_blank', 'noreferrer')),
    iconButton('copy', t('action.copyUrl', { port: String(p.port) }), () => copyText(urlFor(p.port))),
    p.container ? el('button', { type: 'button', class: 'btn', 'data-size': 'small', on: { click: (e) => { e.stopPropagation(); stopContainer(p); } } }, t('action.stopContainer'))
      : p.protected ? el('span', { class: 'small muted', title: p.protected, text: t('ports.protected') })
      : el('button', { type: 'button', class: 'btn', 'data-size': 'small', 'aria-label': t('action.stopProcessOn', { port: String(p.port) }), on: { click: stop } }, t('action.stop')))));
}

// Dev servers bound to every interface (0.0.0.0, ::) or a LAN address can be reached by other devices.
function exposedBadge(p) {
  if (!p.exposed || isSystem(p)) return null;
  const b = badge(t('ports.lan'), 'amber');
  b.title = t('ports.exposedHint', { addresses: p.addresses.join(', ') });
  return el('span', {}, ' ', b);
}

async function stopContainer(p) {
  const c = p.container;
  const ok = await confirmStop({ title: t('dialog.containerTitle', { name: c.name }), text: t('dialog.containerText', { name: c.name, image: c.image }), ok: t('action.stopContainer') });
  if (!ok) return;
  try {
    await api('POST', '/api/docker/stop', { id: c.id });
    toast(t('toast.containerStopped', { name: c.name }));
  } catch (err) {
    toast(err.message, 'error');
  }
  refreshAll();
}

function healthBadge(h) {
  if (h.pending) return badge(t('health.checking'));
  if (h.ok) return badge(t('health.ok', { status: String(h.status), ms: h.ms }), h.status < 500 ? 'green' : 'amber');
  return badge(h.error.replace(/ \(timeout\)/, ''), h.error.startsWith('not an HTTP') ? null : 'red');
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

async function labelPort(p) {
  const value = await openDialog({ title: t('dialog.labelTitle', { port: String(p.port) }), ok: t('dialog.labelOk'), input: { label: t('dialog.labelInput'), value: p.label || '' } });
  if (value === null) return;
  try {
    await api('POST', '/api/labels', { port: p.port, label: value });
  } catch (err) {
    toast(err.message, 'error');
  }
  loadPorts();
}

async function killPort(p) {
  const ok = await confirmStop({
    title: t('dialog.killTitle', { port: String(p.port) }),
    text: t('dialog.killText', { name: p.name || t('common.unknownProcess'), pid: String(p.pid) }),
    ok: t('dialog.killOk'),
  });
  if (!ok) return;
  try {
    const r = await api('POST', '/api/kill', { port: p.port, pid: p.pid });
    toast(t('toast.killed', { pid: String(p.pid), count: r.tree.length - 1 }));
  } catch (err) {
    toast(t('toast.killFailed', { pid: String(p.pid), error: err.message }), 'error');
  }
  state.health.delete(p.port);
  refreshAll();
}

// Stops several port owners, one process tree at a time (a tree can own several ports).
async function killMany(list, kind) {
  const targets = list.filter((p) => !p.protected).filter((p, i, a) => a.findIndex((x) => x.pid === p.pid) === i);
  if (!targets.length) return;
  const ok = await confirmStop({
    title: t(`dialog.killMany.${kind}`, { count: targets.length }),
    text: t('dialog.killManyText', { list: targets.slice(0, 8).map((p) => `${p.name || '?'} :${p.port}`).join(', ') + (targets.length > 8 ? ' …' : '') }),
    ok: t('dialog.killOk'),
  });
  if (!ok) return;
  let done = 0;
  for (const p of targets) {
    try {
      await api('POST', '/api/kill', { port: p.port, pid: p.pid });
      done++;
    } catch (err) {
      toast(t('toast.killFailed', { pid: String(p.pid), error: err.message }), 'error');
    }
  }
  if (done) toast(t('toast.killedMany', { count: done }));
  state.selected.clear();
  refreshAll();
}

// ---------- port details drawer ----------

function openDrawer(key) {
  state.detail = key;
  renderDrawer();
  renderPorts();
  $('drawer').querySelector('.icon-btn')?.focus();
}

function closeDrawer() {
  if (!state.detail) return;
  state.detail = null;
  $('drawer').hidden = true;
  if (state.page === 'ports') renderPorts();
}

function renderDrawer() {
  const drawer = $('drawer');
  const p = (state.ports || []).find((x) => portKey(x) === state.detail);
  if (!p) {
    drawer.hidden = true;
    state.detail = null;
    return;
  }
  const health = state.health.get(p.port);
  const kv = (rows) => el('dl', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => [el('dt', { text: k }), el('dd', {}, v)]));
  drawer.hidden = false;
  keepFocus(drawer, () => drawer.replaceChildren(
    el('div', { class: 'drawer-head' },
      el('h2', { class: 'section-title', id: 'drawer-title', text: t('ports.details', { port: String(p.port) }) }),
      iconButton('x', t('action.close'), closeDrawer)),
    el('div', { class: 'drawer-section' },
      el('div', { class: 'row' },
        button(t('action.open'), () => window.open(urlFor(p.port), '_blank', 'noreferrer'), { iconName: 'external' }),
        button(t('action.copy'), () => copyText(urlFor(p.port)), { iconName: 'copy' }),
        button(t('action.label'), () => labelPort(p), { iconName: 'tag' }),
        p.container ? button(t('action.stopContainer'), () => stopContainer(p), { variant: 'error', iconName: 'stop' })
          : p.protected ? null : button(t('action.stop'), () => killPort(p), { variant: 'error', iconName: 'stop' })),
      p.protected && !p.container && el('p', { class: 'small muted', text: t('ports.protectedReason', { reason: p.protected }) }),
      p.exposed && !isSystem(p) && el('p', { class: 'small', text: t('ports.exposedHint', { addresses: p.addresses.join(', ') }) })),
    el('div', { class: 'drawer-section' }, kv([
      [t('ports.col.process'), p.name || t('common.unknownProcess')],
      [t('ports.pid'), el('span', { class: 'mono', text: String(p.pid ?? '—') })],
      [t('ports.ppid'), el('span', { class: 'mono', text: String(p.ppid ?? '—') })],
      [t('ports.col.source'), badge(t(`source.${p.source}`), SOURCE_TONE[p.source])],
      [t('ports.addresses'), el('span', { class: 'mono', text: p.addresses.join(', ') })],
      [t('ports.col.uptime'), [fmtDuration(p.uptime), p.stale ? ' ' : '', p.stale && badge(t('status.stale'), 'amber')]],
      [t('ports.col.memory'), fmtBytes(p.memory)],
      p.label && [t('ports.label'), p.label],
      p.container && [t('ports.container'), [el('div', { text: p.container.name }), el('div', { class: 'mono small muted', text: `${p.container.image} · ${p.container.id.slice(0, 12)}` })]],
      p.project && [t('ports.col.project'), [el('div', { text: p.project.name }), el('div', { class: 'mono small muted', text: p.project.path })]],
      p.run && [t('ports.startedBy'), t('ports.startedByScript', { script: p.run.script })],
    ])),
    el('div', { class: 'drawer-section' },
      el('div', { class: 'row spread' }, el('h3', { class: 'section-title', text: t('ports.col.http') }),
        button(health ? t('action.checkAgain') : t('action.check'), () => check(p).then(renderDrawer), { variant: 'tertiary' })),
      health && el('div', { class: 'gap-top' }, healthBadge(health))),
    (p.cmd || '') && el('div', { class: 'drawer-section' },
      el('div', { class: 'row spread' }, el('h3', { class: 'section-title', text: t('ports.command') }), iconButton('copy', t('action.copy'), () => copyText(p.cmd))),
      el('pre', { class: 'code-box', text: p.cmd }))));
}

// ---------- network ----------

function renderNetwork() {
  const page = $('page-network');
  const body = pageShell(page, 'network-body', () => [
    pageHead(t('network.title'), t('network.lede')),
    el('form', { class: 'card card-body form-row', autocomplete: 'off', on: { submit: scanSubmit } },
      el('div', { class: 'field' },
        el('label', { for: 'cidr', text: t('network.range') }),
        el('input', { id: 'cidr', placeholder: '192.168.1.0/24', spellcheck: 'false' })),
      el('button', { class: 'btn', 'data-variant': 'primary', type: 'submit', id: 'scan-button' })),
    el('p', { class: 'small muted', text: t('network.note') }),
  ]);
  if (!$('cidr').value && state.networks[0]) $('cidr').value = state.networks[0].cidr;
  const btn = $('scan-button');
  btn.disabled = state.scanning;
  btn.toggleAttribute('aria-busy', state.scanning);
  btn.replaceChildren(icon('wifi'), t(state.scanning ? 'network.scanning' : 'network.scan'));
  const interfaces = state.networks.length > 1 && el('div', { class: 'row' },
    el('span', { class: 'small muted', text: t('network.interfaces') }),
    state.networks.map((n) => button(`${n.interface} · ${n.cidr}`, () => { $('cidr').value = n.cidr; }, { variant: 'tertiary' })));
  // While scanning, keep the live view in place so the radar sweep is not restarted by refreshes.
  if (state.scanning && state.scanView && body.contains(state.scanView.root)) return updateScanView();
  keepFocus(body, () => body.replaceChildren(...[interfaces, networkBody()].filter(Boolean)));
}

// Live scan view: a radar with a blip per address that answered, and one dot per address in the range.
function buildScanView() {
  const sweep = el('div', { class: 'radar-sweep' });
  const radar = el('div', { class: 'radar', 'aria-hidden': 'true' }, sweep);
  const grid = el('div', { class: 'host-grid', 'aria-hidden': 'true' });
  const fill = el('span');
  const text = el('p', { class: 'scan-text', role: 'status' });
  const root = el('div', { class: 'card card-body scan-live', 'aria-busy': 'true' },
    radar,
    el('div', { class: 'scan-side' },
      el('div', { class: 'scan-head' }, el('strong', { text: t('network.scanning') }), el('span', { class: 'mono small muted', id: 'scan-elapsed' })),
      el('div', { class: 'meter-bar scan-bar' }, fill),
      text,
      grid));
  return { root, radar, grid, fill, text, blips: new Set(), started: Date.now() };
}

function updateScanView() {
  const v = state.scanView;
  const p = state.scanProgress;
  if (!v) return;
  const hosts = p?.hosts ?? 0;
  if (v.grid.childElementCount !== hosts) v.grid.replaceChildren(...Array.from({ length: hosts }, () => el('i')));
  const probed = p ? Math.min(hosts, Math.floor(p.done / p.perHost)) : 0;
  const found = new Set(p?.found);
  [...v.grid.children].forEach((dot, i) => { dot.className = found.has(i) ? 'found' : i < probed ? 'done' : ''; });
  for (const i of found) {
    if (v.blips.has(i)) continue;
    v.blips.add(i);
    // Golden-angle spread: stable, evenly scattered positions for each address.
    const angle = (i * 137.508 * Math.PI) / 180;
    const radius = 18 + ((i * 7) % 27);
    const blip = el('span', { class: 'radar-blip' });
    blip.style.left = `${50 + radius * Math.cos(angle)}%`;
    blip.style.top = `${50 + radius * Math.sin(angle)}%`;
    v.radar.append(blip);
  }
  v.fill.style.width = `${p ? Math.round((p.done / p.total) * 100) : 0}%`;
  v.text.textContent = t('network.progress', { probed, hosts, found: found.size });
  const elapsed = $('scan-elapsed');
  if (elapsed) elapsed.textContent = `${fmtNum((Date.now() - v.started) / 1000, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;
}

function networkBody() {
  const r = state.network;
  if (state.scanning) {
    state.scanView ??= buildScanView();
    updateScanView();
    return state.scanView.root;
  }
  if (!r) return null;
  if (r.error) return emptyState({ iconName: 'alert', tone: 'error', title: t('network.failed'), text: r.error });
  if (r.hosts.length === 0) return emptyState({ iconName: 'wifi', title: t('network.noneTitle'), text: t('network.noneText', { cidr: r.cidr }) });
  const q = query();
  const hosts = r.hosts.filter((h) => matches(q, h.host, h.hostname, h.ports.join(' ')));
  return el('div', {},
    el('p', { class: 'muted small', text: t('network.summary', { count: r.hosts.length, cidr: r.cidr, seconds: fmtNum(r.ms / 1000, { maximumFractionDigits: 1 }) }) }),
    el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ['network.col.address', 'network.col.name', 'network.col.ports'].map((k) => el('th', { scope: 'col', text: t(k) })))),
      el('tbody', {}, hosts.map((h) => el('tr', {},
        el('td', { class: 'mono', text: h.host }),
        el('td', { text: h.hostname || '—' }),
        el('td', {}, el('span', { class: 'row' }, h.ports.map((port) => el('a', { class: 'port-link', href: urlFor(port, h.host), target: '_blank', rel: 'noreferrer', text: String(port) }))))))))));
}

async function scanSubmit(e) {
  e.preventDefault();
  if (state.scanning) return;
  const cidr = $('cidr').value.trim();
  state.scanning = true;
  state.scanProgress = null;
  state.scanView = null;
  renderNetwork();
  const tick = setInterval(updateScanView, 100);
  try {
    state.network = await api('POST', '/api/scan', { cidr: cidr || undefined });
  } catch (err) {
    state.network = { error: err.message };
  }
  clearInterval(tick);
  state.scanning = false;
  state.scanView = null;
  renderNetwork();
}

// ---------- settings ----------

function renderSettings() {
  const page = $('page-settings');
  const s = state.system;
  const setting = (titleKey, descKey, control) => el('div', { class: 'setting' },
    el('div', { class: 'setting-text' }, el('div', { class: 'section-title', text: t(titleKey) }), descKey && el('p', { text: t(descKey) })), control);
  const card = (titleKey, ...children) => el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('h3', { class: 'section-title', text: t(titleKey) })), children);

  const langSelect = el('select', { 'aria-label': t('settings.language'), on: { change: (e) => setLang(e.target.value) } },
    Object.entries(LANGS).map(([code, name]) => el('option', { value: code, selected: code === i18n.lang, text: name })));
  const refreshSelect = el('select', { 'aria-label': t('settings.refresh'), on: { change: (e) => { setPref('refresh', Number(e.target.value)); schedulePoll(); } } },
    [2, 5, 10, 30, 0].map((n) => el('option', { value: String(n), selected: prefs.refresh === n, text: n ? t('settings.everySeconds', { count: n }) : t('settings.manual') })));
  const toggle = (key, label, onChange) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: prefs[key], on: { change: (e) => { setPref(key, e.target.checked); onChange?.(); } } }), el('span', { class: 'sr-only', text: label }));
  const about = s ? [
    ['settings.version', s.version], ['settings.node', s.node], ['settings.platform', `${s.platform} · ${s.arch}`],
    ['settings.host', s.hostname], ['settings.pid', String(s.pid)],
  ] : [];

  page.dataset.lang = `${i18n.lang}|${state.system ? 1 : 0}`;
  keepFocus(page, () => page.replaceChildren(
    pageHead(t('settings.title'), t('settings.lede')),
    el('div', { class: 'settings' },
      card('settings.appearance',
        setting('settings.language', 'settings.languageHint', langSelect),
        setting('settings.theme', null, segmented(t('settings.theme'), [
          { value: 'auto', iconName: 'monitor', text: t('theme.auto') },
          { value: 'light', iconName: 'sun', text: t('theme.light') },
          { value: 'dark', iconName: 'moon', text: t('theme.dark') },
        ], currentTheme(), (v) => { setTheme(v); renderSettings(); })),
        setting('settings.compact', 'settings.compactHint', toggle('collapsed', t('settings.compact'), applyCollapsed))),
      card('settings.behavior',
        setting('settings.refresh', 'settings.refreshHint', refreshSelect),
        setting('settings.confirm', 'settings.confirmHint', toggle('confirm', t('settings.confirm'))),
        setting('settings.showSystem', 'settings.showSystemHint', toggle('showSystem', t('settings.showSystem'), renderNav))),
      card('settings.shortcuts', el('dl', { class: 'shortcuts' },
        [['Ctrl', 'K'], ['/'], ['R'], ['1', '–', '5'], ['['], ['Esc']].map((keys, i) => [
          el('dt', {}, keys.map((k) => (k === '–' ? el('span', { text: k }) : el('kbd', { text: k })))),
          el('dd', { text: t(`shortcut.${i}`) })]))),
      card('settings.about',
        el('div', { class: 'card-body' },
          el('dl', { class: 'kv' }, about.map(([k, v]) => [el('dt', { text: t(k) }), el('dd', { class: 'mono', text: v })]),
            s && [el('dt', { text: t('settings.configDir') }), el('dd', {}, el('span', { class: 'mono', text: s.configDir }), ' ', iconButton('copy', t('action.copy'), () => copyText(s.configDir)))]),
          el('div', { class: 'row gap-top' },
            el('a', { class: 'btn', 'data-size': 'small', href: 'https://github.com/muazskc-dev/localhub', target: '_blank', rel: 'noreferrer' }, icon('external'), 'GitHub'),
            el('a', { class: 'btn', 'data-size': 'small', href: 'https://www.npmjs.com/package/lochub', target: '_blank', rel: 'noreferrer' }, icon('external'), 'npm')))))));
}

// ---------- output dock ----------

const ANSI_CLASS = { 1: 'ansi-bold', 31: 'ansi-red', 91: 'ansi-red', 32: 'ansi-green', 92: 'ansi-green', 33: 'ansi-yellow', 93: 'ansi-yellow', 34: 'ansi-blue', 94: 'ansi-blue', 36: 'ansi-blue', 96: 'ansi-blue', 90: 'ansi-gray', 2: 'ansi-gray' };
const MAX_LOG_LINES = 1000;

function logLine(line, filter) {
  const div = el('div', { class: `log-${line.stream}` });
  let classes = [];
  const addText = (text) => {
    if (!filter) return div.append(classes.length ? el('span', { class: classes.join(' '), text }) : text);
    // Highlight matches of the filter text (case-insensitive) with <mark>.
    const lower = text.toLowerCase();
    let i = 0;
    for (let at = lower.indexOf(filter); at !== -1; at = lower.indexOf(filter, i)) {
      if (at > i) div.append(el('span', { class: classes.join(' '), text: text.slice(i, at) }));
      div.append(el('mark', { class: classes.join(' '), text: text.slice(at, at + filter.length) }));
      i = at + filter.length;
    }
    if (i < text.length) div.append(el('span', { class: classes.join(' '), text: text.slice(i) }));
  };
  for (const [i, part] of line.text.split(/\x1b\[([0-9;]*)m/).entries()) {
    if (i % 2 === 1) {
      for (const code of part.split(';').map(Number)) {
        if (code === 0 || part === '') classes = [];
        else if (code === 39) classes = classes.filter((c) => c === 'ansi-bold');
        else if (code === 22) classes = classes.filter((c) => c !== 'ansi-bold' && c !== 'ansi-gray');
        else if (ANSI_CLASS[code]) classes.push(ANSI_CLASS[code]);
      }
    } else if (part) addText(part);
  }
  return div;
}

const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');

async function openLog(id, script) {
  const key = runKey(id, script);
  if (!state.dock.tabs.some((x) => x.key === key)) state.dock.tabs.push({ key, id, script });
  state.dock.active = key;
  setPref('dockMinimized', false);
  try {
    const { lines } = await api('GET', `/api/logs?id=${encodeURIComponent(id)}&script=${encodeURIComponent(script)}`);
    state.logs.set(key, lines);
  } catch (err) {
    state.logs.set(key, [{ stream: 'err', text: t('dock.loadError', { error: err.message }) }]);
  }
  state.dock.shown = null;
  renderDock();
  scrollDock(true);
}

function closeLog(key) {
  const i = state.dock.tabs.findIndex((x) => x.key === key);
  if (i === -1) return;
  state.dock.tabs.splice(i, 1);
  state.logs.delete(key);
  if (state.dock.active === key) state.dock.active = state.dock.tabs[Math.max(0, i - 1)]?.key ?? null;
  renderDock();
}

function scrollDock(force) {
  const box = $('dock-body');
  if (force || state.dock.follow) box.scrollTop = box.scrollHeight;
}

function renderDock() {
  const dock = $('dock');
  const { tabs, active } = state.dock;
  dock.hidden = tabs.length === 0;
  if (!tabs.length) return;
  dock.dataset.minimized = String(prefs.dockMinimized);
  dock.style.height = `${prefs.dockHeight}px`;
  $('dock-handle').setAttribute('aria-label', t('dock.resize'));

  $('dock-tabs').replaceChildren(...tabs.map((tab) => {
    const p = projectById(tab.id);
    const run = p?.runs.find((r) => r.script === tab.script);
    const on = run?.status === 'running';
    return el('div', { class: 'dock-tab', 'data-active': String(tab.key === active) },
      el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(tab.key === active),
        on: { click: () => { state.dock.active = tab.key; setPref('dockMinimized', false); renderDock(); scrollDock(true); } },
      }, dot(on ? 'green' : run && !run.stopped && run.exitCode ? 'red' : null), `${p?.name || '?'} › ${tab.script}`),
      el('button', { type: 'button', class: 'tab-close', 'aria-label': t('dock.closeTab', { name: `${p?.name || ''} ${tab.script}` }), title: t('action.close'), on: { click: () => closeLog(tab.key) } }, icon('x')));
  }));

  const filterInput = $('dock-filter') || el('input', { id: 'dock-filter', type: 'search', spellcheck: 'false', on: { input: (e) => { state.dock.filter = e.target.value; renderDockBody(); } } });
  filterInput.placeholder = t('dock.filter');
  filterInput.setAttribute('aria-label', t('dock.filter'));
  const tab = tabs.find((x) => x.key === active);
  const p = tab && projectById(tab.id);
  const run = p?.runs.find((r) => r.script === tab.script);
  $('dock-tools').replaceChildren(
    filterInput,
    run?.status === 'running' && iconButton('restart', t('action.restartScript', { script: tab.script, project: p.name }), () => restartScript(p, tab.script)),
    run?.status === 'running' && iconButton('stop', t('action.stopScript', { script: tab.script, project: p.name }), () => stopScript(p, tab.script), { tone: 'danger' }),
    iconButton('follow', t('dock.follow'), () => { state.dock.follow = !state.dock.follow; renderDock(); scrollDock(); }, { pressed: state.dock.follow }),
    iconButton('copy', t('dock.copy'), () => copyText((state.logs.get(active) || []).map((l) => plain(l.text)).join('\n'))),
    iconButton('trash', t('dock.clear'), () => { state.logs.set(active, []); renderDockBody(); }),
    iconButton(prefs.dockMinimized ? 'chevronUp' : 'chevronDown', t(prefs.dockMinimized ? 'dock.expand' : 'dock.minimize'), () => { setPref('dockMinimized', !prefs.dockMinimized); renderDock(); scrollDock(true); }),
    iconButton('x', t('dock.closeAll'), () => { state.dock.tabs = []; state.logs.clear(); state.dock.active = null; renderDock(); }));
  $('dock-body').setAttribute('aria-label', t('dock.title'));
  if (state.dock.shown !== active) renderDockBody();
}

function renderDockBody() {
  state.dock.shown = state.dock.active;
  const filter = state.dock.filter.trim().toLowerCase();
  const lines = (state.logs.get(state.dock.active) || []).filter((l) => !filter || plain(l.text).toLowerCase().includes(filter));
  $('dock-body').replaceChildren(...lines.map((l) => logLine(l, filter)));
  scrollDock();
}

// Drag (or arrow keys on the handle) to resize the dock; the height is remembered.
(() => {
  const handle = $('dock-handle');
  const clamp = (h) => Math.round(Math.min(Math.max(h, 120), window.innerHeight * 0.75));
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startH = $('dock').offsetHeight;
    const move = (ev) => { $('dock').style.height = `${clamp(startH + startY - ev.clientY)}px`; };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      setPref('dockHeight', $('dock').offsetHeight);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  });
  handle.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0;
    if (!step) return;
    e.preventDefault();
    setPref('dockHeight', clamp(prefs.dockHeight + step));
    $('dock').style.height = `${prefs.dockHeight}px`;
  });
})();

// ---------- command palette (Ctrl+K) ----------

function paletteCommands() {
  const cmds = [];
  PAGES.forEach((p) => cmds.push({ text: t('palette.goTo', { page: t(`nav.${p}`) }), group: t('palette.navigation'), iconName: PAGE_ICONS[p], run: () => selectPage(p, { focus: true }) }));
  cmds.push({ text: t('action.refresh'), group: t('palette.general'), iconName: 'refresh', run: refreshAll });
  for (const p of state.projects || []) {
    for (const script of Object.keys(p.scripts)) {
      const on = p.runs.some((r) => r.script === script && r.status === 'running');
      cmds.push(on
        ? { text: t('action.stopScript', { script, project: p.name }), group: p.name, iconName: 'stop', run: () => stopScript(p, script) }
        : { text: t('action.runScript', { script, project: p.name }), group: p.name, iconName: 'play', run: () => runScript(p, script) });
      if (on) cmds.push({ text: t('action.restartScript', { script, project: p.name }), group: p.name, iconName: 'restart', run: () => restartScript(p, script) });
    }
    cmds.push({ text: t('projects.openFolderOf', { project: p.name }), group: p.name, iconName: 'folderOpen', run: () => openFolder(p) });
  }
  for (const p of (state.ports || []).filter((x) => !isSystem(x))) {
    cmds.push({ text: t('action.openPort', { port: String(p.port) }), group: p.name || t('ports.title'), iconName: 'external', run: () => window.open(urlFor(p.port), '_blank', 'noreferrer') });
    if (!p.protected) cmds.push({ text: t('action.stopProcessOn', { port: String(p.port) }), group: p.name || t('ports.title'), iconName: 'stop', run: () => killPort(p) });
  }
  for (const v of ['auto', 'light', 'dark']) cmds.push({ text: t('palette.theme', { theme: t(`theme.${v}`) }), group: t('settings.theme'), iconName: v === 'auto' ? 'monitor' : v === 'light' ? 'sun' : 'moon', run: () => setTheme(v) });
  for (const [code, name] of Object.entries(LANGS)) cmds.push({ text: name, group: t('settings.language'), iconName: 'command', run: () => setLang(code) });
  cmds.push({ text: t('palette.toggleSidebar'), group: t('palette.general'), iconName: 'chevronLeft', run: toggleCollapsed });
  return cmds;
}

const palette = { items: [], index: 0 };

function openPalette() {
  if ($('palette').open) return;
  $('palette-input').value = '';
  $('palette-input').placeholder = t('palette.placeholder');
  $('palette-input').setAttribute('aria-label', t('palette.placeholder'));
  $('palette').showModal();
  renderPalette();
}

function renderPalette() {
  const words = $('palette-input').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  palette.items = paletteCommands().filter((c) => words.every((w) => `${c.text} ${c.group}`.toLowerCase().includes(w))).slice(0, 60);
  palette.index = Math.min(palette.index, Math.max(0, palette.items.length - 1));
  const list = $('palette-list');
  if (!palette.items.length) {
    list.replaceChildren(el('li', { class: 'palette-empty', role: 'presentation', text: t('palette.empty') }));
    $('palette-input').removeAttribute('aria-activedescendant');
    return;
  }
  list.replaceChildren(...palette.items.map((c, i) => el('li', {
    id: `pal-${i}`, role: 'option', 'aria-selected': String(i === palette.index),
    on: { click: () => runPalette(i), mousemove: () => { if (palette.index !== i) { palette.index = i; renderPalette(); } } },
  }, icon(c.iconName), el('span', { text: c.text }), el('span', { class: 'group', text: c.group }))));
  $('palette-input').setAttribute('aria-activedescendant', `pal-${palette.index}`);
  $(`pal-${palette.index}`)?.scrollIntoView({ block: 'nearest' });
}

function runPalette(i) {
  const cmd = palette.items[i];
  $('palette').close();
  cmd?.run();
}

$('palette-input').addEventListener('input', () => { palette.index = 0; renderPalette(); });
$('palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = palette.items.length;
    if (n) palette.index = (palette.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    renderPalette();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    runPalette(palette.index);
  }
});
$('palette').addEventListener('click', (e) => { if (e.target === $('palette')) $('palette').close(); });

// ---------- theme, language, sidebar ----------

const currentTheme = () => document.documentElement.dataset.theme || 'auto';

function setTheme(v) {
  if (v === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
  try { v === 'auto' ? localStorage.removeItem('localhub-theme') : localStorage.setItem('localhub-theme', v); } catch { /* ignore */ }
  renderStatic();
}

async function setLang(code) {
  try { localStorage.setItem('localhub-lang', code); } catch { /* ignore */ }
  await loadLang(code);
  renderStatic();
  renderChrome();
  render();
  renderDock();
}

function applyCollapsed() {
  $('app').dataset.collapsed = String(prefs.collapsed);
  renderStatic();
  renderNav();
}

function toggleCollapsed() {
  setPref('collapsed', !prefs.collapsed);
  applyCollapsed();
}

// Text of the fixed chrome (sidebar foot, top bar, data-i18n elements).
function renderStatic() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  $('lang-quick').replaceChildren(...Object.entries(LANGS).map(([code, name]) => el('option', { value: code, selected: code === i18n.lang, text: name })));
  const theme = currentTheme();
  const next = { auto: 'light', light: 'dark', dark: 'auto' }[theme];
  $('theme-toggle').replaceChildren(icon(theme === 'auto' ? 'monitor' : theme === 'light' ? 'sun' : 'moon'));
  $('theme-toggle').setAttribute('aria-label', t('theme.toggle', { theme: t(`theme.${theme}`), next: t(`theme.${next}`) }));
  $('theme-toggle').title = $('theme-toggle').getAttribute('aria-label');
  $('collapse').replaceChildren(icon('chevronLeft'));
  $('collapse').setAttribute('aria-label', t(prefs.collapsed ? 'sidebar.expand' : 'sidebar.collapse'));
  $('collapse').title = $('collapse').getAttribute('aria-label');
  $('collapse').setAttribute('aria-expanded', String(!prefs.collapsed));
  $('menu').replaceChildren(icon('menu'));
  $('menu').setAttribute('aria-label', t('sidebar.menu'));
  $('refresh').replaceChildren(icon('refresh'), el('span', { class: 'label', text: t('action.refresh') }));
  $('refresh').title = `${t('action.refresh')} (R)`;
  $('palette-open').replaceChildren(icon('command'), el('span', { class: 'label', text: t('palette.open') }), el('kbd', { text: 'Ctrl K' }));
  $('palette-open').setAttribute('aria-label', `${t('palette.open')} (Ctrl+K)`);
}

$('lang-quick').addEventListener('change', (e) => setLang(e.target.value));
$('theme-toggle').addEventListener('click', () => setTheme({ auto: 'light', light: 'dark', dark: 'auto' }[currentTheme()]));
$('collapse').addEventListener('click', toggleCollapsed);
$('menu').addEventListener('click', () => { $('app').dataset.menu = 'open'; $('scrim').hidden = false; $('nav').querySelector('.nav-item')?.focus(); });
$('scrim').addEventListener('click', () => { $('app').dataset.menu = 'closed'; $('scrim').hidden = true; });
$('palette-open').addEventListener('click', openPalette);
$('refresh').addEventListener('click', refreshAll);
$('search').addEventListener('input', render);

function clearSearch() {
  $('search').value = '';
  render();
}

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
    state.updatedAt = Date.now();
  } catch (err) {
    state.portsError = err.message;
    if (state.ports) toast(t('toast.portsFailed', { error: err.message }), 'error');
  }
  render();
}

async function loadSystem() {
  try {
    state.system = await api('GET', '/api/system');
    $('version').textContent = `v${state.system.version}`;
  } catch { /* meters show dashes */ }
  renderMeters();
}

// Renders the visible page plus the chrome (counts, meters).
function render() {
  renderChrome();
  if (state.page === 'settings') {
    // Settings holds open selects; rebuild it only when its text or data is out of date.
    if ($('page-settings').dataset.lang !== `${i18n.lang}|${state.system ? 1 : 0}`) renderSettings();
  } else ({ overview: renderOverview, projects: renderProjects, ports: renderPorts, network: renderNetwork })[state.page]();
  if (state.dock.tabs.length) renderDockTabsOnly();
}

// Run state changes the dock's dots and buttons; the log body itself is updated by events.
function renderDockTabsOnly() {
  keepFocus($('dock'), renderDock);
}

let refreshing = null;
let refreshAgain = false;
function refreshAll() {
  if (refreshing) {
    refreshAgain = true;
    return refreshing;
  }
  refreshing = Promise.all([loadPorts(), loadProjects(), loadSystem()]).finally(() => {
    refreshing = null;
    if (refreshAgain) {
      refreshAgain = false;
      refreshAll();
    }
  });
  return refreshing;
}

let pollTimer = null;
function schedulePoll() {
  clearInterval(pollTimer);
  if (prefs.refresh > 0) pollTimer = setInterval(() => { if (!document.hidden && !$('dialog').open && !$('palette').open) refreshAll(); }, prefs.refresh * 1000);
}

function waitAndReload() {
  const timer = setInterval(async () => {
    const ok = await fetch('/api/health').then((r) => r.ok).catch(() => false);
    if (ok) {
      clearInterval(timer);
      location.reload();
    }
  }, 2000);
}

function connectEvents() {
  const events = new EventSource(`/api/events?token=${token}`);
  events.addEventListener('open', () => { state.connected = true; renderChrome(); });
  events.addEventListener('error', () => {
    state.connected = false;
    renderChrome();
    // A restarted LocalHub has a new token, so the stream is refused for good: reload once it is back.
    if (events.readyState === EventSource.CLOSED) waitAndReload();
  });
  events.addEventListener('log', (e) => {
    const line = JSON.parse(e.data);
    const lines = state.logs.get(line.key);
    if (!lines) return;
    lines.push(line);
    if (lines.length > MAX_LOG_LINES) lines.shift();
    if (line.key !== state.dock.active || prefs.dockMinimized) return;
    const filter = state.dock.filter.trim().toLowerCase();
    if (filter && !plain(line.text).toLowerCase().includes(filter)) return;
    const box = $('dock-body');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.append(logLine(line, filter));
    while (box.childNodes.length > MAX_LOG_LINES) box.firstChild.remove();
    if (state.dock.follow && atBottom) box.scrollTop = box.scrollHeight;
  });
  events.addEventListener('run', () => refreshAll());
  events.addEventListener('scan', (e) => {
    if (!state.scanning) return; // a scan started from the terminal UI
    state.scanProgress = JSON.parse(e.data);
    if (state.page === 'network') updateScanView();
  });
  events.addEventListener('activity', (e) => {
    state.activity.push(JSON.parse(e.data));
    if (state.activity.length > 100) state.activity.shift();
    if (state.page === 'overview') renderOverview();
  });
}

// ---------- keyboard ----------

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || $('dialog').open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    $('palette').open ? $('palette').close() : openPalette();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || $('palette').open) return;
  const typing = e.target.closest('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape') {
    if (typing && e.target.id === 'search' && e.target.value) return clearSearch();
    if (typing) return e.target.blur();
    if ($('app').dataset.menu === 'open') { $('app').dataset.menu = 'closed'; $('scrim').hidden = true; return; }
    if (state.detail) return closeDrawer();
    if (state.dock.tabs.length && !prefs.dockMinimized) { setPref('dockMinimized', true); renderDock(); }
    return;
  }
  if (typing) return;
  if (e.key === '/') {
    if ($('search-box').hidden) return;
    e.preventDefault();
    $('search').focus();
  } else if (e.key === 'r' || e.key === 'R') {
    refreshAll();
    toast(t('toast.refreshed'));
  } else if (e.key === '[') {
    toggleCollapsed();
  } else if (/^[1-5]$/.test(e.key)) {
    selectPage(PAGES[Number(e.key) - 1], { focus: true });
  }
});

// ---------- start ----------

(async () => {
  await loadLang(detectLang()).catch(() => {});
  $('app').dataset.collapsed = String(prefs.collapsed);
  renderStatic();
  selectPage(location.hash.slice(1));
  api('GET', '/api/network').then(({ networks }) => { state.networks = networks; if (state.page === 'network') renderNetwork(); }).catch(() => {});
  api('GET', '/api/activity').then(({ activity }) => { state.activity = activity.concat(state.activity.filter((e) => e.t > (activity.at(-1)?.t ?? 0))); if (state.page === 'overview') renderOverview(); }).catch(() => {});
  connectEvents();
  refreshAll();
  schedulePoll();
})();
