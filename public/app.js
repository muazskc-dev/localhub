/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, PAGES, PAGE_ICONS, api, button, dot, el, icon, isSystem, keepFocus, prefs, runningRuns, setPref, state, toast, token } from './js/core.js';
import { renderOverview } from './js/overview.js';
import { renderProjects } from './js/projects.js';
import { closeDrawer, renderPorts } from './js/ports.js';
import { renderNetwork, updateScanView } from './js/network.js';
import { renderShares } from './js/shares.js';
import { loadUpdates, renderUpdates, updateWaiting } from './js/updates.js';
import { renderSettings } from './js/settings.js';
import { MAX_LOG_LINES, logLine, plain, renderDock } from './js/dock.js';
import { openPalette, palette } from './js/palette.js';
import { bindSelectPage, renderSidebar } from './js/sidebar.js';

// ---------- navigation ----------

export function selectPage(name, { focus = false } = {}) {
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

export function renderNav() {
  const running = runningRuns().length;
  const ports = (state.ports || []).filter((p) => !isSystem(p));
  const orphans = ports.filter((p) => p.source === 'orphan').length;
  const counts = { projects: state.projects?.length, ports: state.ports ? ports.length : null, shares: state.shares?.shares?.length || null };
  $('nav').replaceChildren(...PAGES.map((p, i) => el('button', {
    type: 'button', class: 'nav-item', 'aria-current': p === state.page ? 'page' : null,
    title: prefs.collapsed ? t(`nav.${p}`) : null,
    on: { click: () => selectPage(p, { focus: true }) },
  },
  icon(PAGE_ICONS[p]),
  el('span', { class: 'nav-label', text: t(`nav.${p}`) }),
  p === 'projects' && running > 0 && el('span', { class: 'dot', 'data-tone': 'green', title: t('nav.runningCount', { count: running }) }),
  p === 'ports' && orphans > 0 && el('span', { class: 'nav-alert', title: t('nav.orphanCount', { count: orphans }) }),
  p === 'updates' && updateWaiting() && el('span', { class: 'badge nav-new', 'data-tone': 'blue', text: t('updates.new') }),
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
  $('meters-body').replaceChildren(...[ // replaceChildren would print a null as text
    meter(t('system.cpu'), s.cpu, s.cpu == null ? '—' : fmtNum(s.cpu / 100, { style: 'percent' })),
    meter(t('system.memory'), Math.round((mem / s.memory.total) * 100), `${fmtBytes(mem)} / ${fmtBytes(s.memory.total)}`),
    s.disk && meter(t('system.disk'), Math.round((disk / s.disk.total) * 100), `${fmtBytes(disk)} / ${fmtBytes(s.disk.total)}`),
    el('div', { class: 'meter-host mono', title: s.hostname, text: s.hostname }),
  ].filter(Boolean));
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
  renderSidebar();
  renderMeters();
}

// ---------- theme, language, sidebar ----------

export const currentTheme = () => document.documentElement.dataset.theme || 'auto';

export function setTheme(v) {
  if (v === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
  try { v === 'auto' ? localStorage.removeItem('localhub-theme') : localStorage.setItem('localhub-theme', v); } catch { /* ignore */ }
  renderStatic();
}

export async function setLang(code) {
  try { localStorage.setItem('localhub-lang', code); } catch { /* ignore */ }
  await loadLang(code);
  renderStatic();
  renderChrome();
  render();
  renderDock();
}

export function applyCollapsed() {
  $('app').dataset.collapsed = String(prefs.collapsed);
  renderStatic();
  renderNav();
}

export function toggleCollapsed() {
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
  $('refresh').replaceChildren(icon('refresh'));
  $('refresh').title = `${t('action.refresh')} (R)`;
  $('refresh').setAttribute('aria-label', t('action.refresh'));
  $('side-add').replaceChildren(icon('plus'));
  $('side-add').setAttribute('aria-label', t('projects.add'));
  $('side-add').title = t('projects.add');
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
$('side-add').addEventListener('click', () => { selectPage('projects'); $('add-path')?.focus(); });
bindSelectPage(selectPage);
$('search').addEventListener('input', render);

export function clearSearch() {
  $('search').value = '';
  render();
}

// ---------- loading ----------

export async function loadProjects() {
  try {
    ({ projects: state.projects } = await api('GET', '/api/projects'));
    state.projectsError = null;
  } catch (err) {
    state.projectsError = err.message;
  }
  render();
}

export async function loadPorts() {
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
export function render() {
  renderChrome();
  if (state.page === 'settings') {
    // Settings holds open selects; rebuild it only when its text or data is out of date.
    if ($('page-settings').dataset.lang !== `${i18n.lang}|${state.system ? 1 : 0}|${state.hubSettings ? 1 : 0}`) renderSettings();
  } else ({ overview: renderOverview, projects: renderProjects, ports: renderPorts, network: renderNetwork, shares: renderShares, updates: renderUpdates })[state.page]();
  if (state.dock.tabs.length) renderDockTabsOnly();
}

// Run state changes the dock's dots and buttons; the log body itself is updated by events.
function renderDockTabsOnly() {
  keepFocus($('dock'), renderDock);
}

let refreshing = null;
let refreshAgain = false;
export function refreshAll() {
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
export function schedulePoll() {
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
  state.events = events; // pages listen to it for their own events (the cloudflared download)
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
  events.addEventListener('failure', (e) => {
    const f = JSON.parse(e.data);
    state.failures.unshift(f);
    state.failures.length = Math.min(state.failures.length, 20);
    if (f.notify !== false) toast(t('failures.toast', { script: f.script, project: f.project }), 'error');
    if (f.notify !== false && prefs.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(t('failures.toast', { script: f.script, project: f.project }), { body: f.summary || '', tag: `failure-${f.projectId}-${f.script}` });
    }
    if (state.page === 'overview') renderOverview();
  });
  events.addEventListener('shares', (e) => {
    if (state.shares) state.shares = { ...state.shares, ...JSON.parse(e.data) };
    renderNav();
    if (state.page === 'shares') renderShares();
  });
  events.addEventListener('update', (e) => {
    const before = state.updates;
    state.updates = { ...before, ...JSON.parse(e.data) };
    // Installed in the background (automatic updates): say so once.
    if (state.updates.installed && state.updates.installed !== before?.installed) toast(t('updates.installedToast', { version: state.updates.installed }));
    renderNav();
    if (state.page === 'updates') renderUpdates();
  });
  events.addEventListener('update-line', (e) => {
    (state.updateLines ??= []).push(JSON.parse(e.data).line);
    state.updateLines.splice(0, Math.max(0, state.updateLines.length - 30));
    if (state.page === 'updates') renderUpdates();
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
  } else if (/^[1-7]$/.test(e.key)) {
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
  api('GET', '/api/failures').then(({ failures }) => { state.failures = failures; if (state.page === 'overview') renderOverview(); }).catch(() => {});
  api('GET', '/api/activity').then(({ activity }) => { state.activity = activity.concat(state.activity.filter((e) => e.t > (activity.at(-1)?.t ?? 0))); if (state.page === 'overview') renderOverview(); }).catch(() => {});
  connectEvents();
  loadUpdates().then(() => { renderNav(); if (state.page === 'updates') renderUpdates(); });
  refreshAll();
  schedulePoll();
})();
