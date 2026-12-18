/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */

export const token = document.querySelector('meta[name="localhub-token"]').content;
export const $ = (id) => document.getElementById(id);

export const PAGES = ['overview', 'projects', 'ports', 'network', 'shares', 'updates', 'settings'];
export const PAGE_ICONS = { overview: 'grid', projects: 'folder', ports: 'plug', network: 'wifi', shares: 'share', updates: 'download', settings: 'gear' };
export const MAIN_SCRIPTS = ['dev', 'start', 'serve', 'preview'];

export const state = {
  page: 'overview',
  projects: null, // null = not loaded yet
  ports: null,
  projectsError: null,
  portsError: null,
  system: null,
  activity: [],
  failures: [], // scripts that exited with an error, newest first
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

const PREF_DEFAULTS = { refresh: 5, confirm: true, collapsed: false, projectView: 'grid', dockHeight: 320, dockMinimized: false, showSystem: false, notify: false };
export const prefs = (() => {
  try {
    return { ...PREF_DEFAULTS, ...JSON.parse(localStorage.getItem('localhub-prefs') || '{}') };
  } catch {
    return { ...PREF_DEFAULTS };
  }
})();
export function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem('localhub-prefs', JSON.stringify(prefs)); } catch { /* ignore */ }
}

// ---------- helpers ----------

export async function api(method, url, body) {
  // fetch only rejects when nothing answers: LocalHub was stopped, not the request refused.
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-LocalHub-Token': token } : { 'X-LocalHub-Token': token },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw Object.assign(new Error(t('error.offline')), { status: 0, data: {} });
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || t('error.request', { status: res.status })), { status: res.status, data });
  return data;
}

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else if (k === 'spellcheck' || k === 'list') node.setAttribute(k, v); // read-only as properties
    else if (k in node && !k.includes('-')) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}

// Static icon markup (never contains user data). 24x24, 1.5 stroke.
const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  code: P('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'),
  chevronRight: P('<path d="m9 6 6 6-6 6"/>'),
  grid: P('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  folder: P('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  folderOpen: P('<path d="M3 17V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1"/><path d="M3 17l2.4-6.4A1 1 0 0 1 6.3 10H21l-2.6 7.4a1 1 0 0 1-.9.6H4a1 1 0 0 1-1-1z"/>'),
  plug: P('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'),
  share: P('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4"/>'),
  phone: P('<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>'),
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
  download: P('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  refresh: P('<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>'),
  list: P('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'),
  command: P('<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>'),
  broom: P('<path d="M14 4l6 6M9.5 8.5l6 6M4 20l5.5-11.5 6 6z"/>'),
  minimize: P('<path d="M5 12h14"/>'),
  follow: P('<path d="M12 5v14M6 13l6 6 6-6"/>'),
};
export const icon = (name) => { const s = el('span'); s.innerHTML = ICONS[name]; return s.firstChild; };

export function button(text, onClick, { variant, size = 'small', label, title, iconName, disabled } = {}) {
  return el('button', { type: 'button', class: 'btn', 'data-variant': variant, 'data-size': size, 'aria-label': label, title, disabled, on: { click: onClick } }, iconName && icon(iconName), text);
}

// A small chart of values over time: a line with a soft area under it. `max` fixes the top of the
// scale (100 for percentages), so charts side by side compare; otherwise the largest value is.
export function spark(values, { width = 120, height = 32, max = 0, label } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'spark');
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  const v = values.length ? values.map((x) => x ?? 0) : [0];
  const top = Math.max(max, ...v, 1);
  const pts = v.map((y, i) => [v.length === 1 ? width : (i / (v.length - 1)) * width, height - 1 - (y / top) * (height - 2)]);
  if (pts.length === 1) pts.unshift([0, pts[0][1]]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  for (const [cls, d] of [['spark-area', `${line} L${width} ${height} L0 ${height} Z`], ['spark-line', line]]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('class', cls);
    path.setAttribute('d', d);
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
  }
  return svg;
}

export function iconButton(iconName, label, onClick, { pressed, tone } = {}) {
  return el('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, 'aria-pressed': pressed == null ? null : String(pressed), 'data-tone': tone, on: { click: onClick } }, icon(iconName));
}

// Color never carries meaning alone: every badge and dot sits next to text.
export const badge = (text, tone, cls) => el('span', { class: `badge${cls ? ` ${cls}` : ''}`, 'data-tone': tone, text });
export const dot = (tone) => el('span', { class: 'dot', 'data-tone': tone, 'aria-hidden': 'true' });

export function segmented(label, options, value, onChange) {
  return el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    options.map((o) => el('button', {
      type: 'button', role: 'radio', 'aria-checked': String(o.value === value), title: o.title,
      on: { click: () => onChange(o.value) },
    }, o.iconName && icon(o.iconName), o.text, o.count != null && el('span', { class: 'seg-count', text: fmtNum(o.count) }))));
}

export function emptyState({ iconName, title, text, action, tone }) {
  return el('div', { class: 'empty', 'data-tone': tone },
    el('div', { class: 'empty-icon' }, icon(iconName)),
    el('h3', { text: title }),
    text && el('p', { text }),
    action);
}

export function pageHead(title, lede, ...tools) {
  return el('div', { class: 'page-head' },
    el('div', {}, el('h2', { text: title }), lede && el('p', { class: 'lede', text: lede })),
    tools.length ? el('div', { class: 'row' }, tools) : null);
}

export function toast(text, tone) {
  const node = el('div', { class: 'toast', 'data-tone': tone, text });
  $('toasts').append(node);
  setTimeout(() => node.remove(), tone === 'error' ? 8000 : 4000);
}

// Re-renders `container` with fn() and puts keyboard focus back on the matching control, so
// the periodic refresh never steals focus from a keyboard user.
const focusSig = (n) => `${n.tagName}|${n.id || n.getAttribute('aria-label') || n.textContent.trim()}`;
export function keepFocus(container, fn) {
  const a = document.activeElement;
  const sig = a && a !== container && container.contains(a) ? focusSig(a) : null;
  fn();
  if (sig && !container.contains(document.activeElement)) [...container.querySelectorAll(a.tagName)].find((n) => focusSig(n) === sig)?.focus();
}

// Builds a page's fixed part (heading, forms) once per language, so typing in its inputs
// survives refreshes; only the part in `bodyId` is rebuilt.
export function pageShell(page, bodyId, build) {
  if (page.dataset.lang !== i18n.lang) {
    page.replaceChildren(...build().filter(Boolean), el('div', { id: bodyId }));
    page.dataset.lang = i18n.lang;
  }
  return $(bodyId);
}

export const urlFor = (port, host = 'localhost') => `http://${host}:${port}/`;
export const query = () => $('search').value.trim().toLowerCase();
export const matches = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q);
export const portKey = (p) => `${p.port}/${p.pid}`;
export const runKey = (id, script) => `${id}:${script}`;
export const projectById = (id) => state.projects?.find((p) => p.id === id);
export const runningRuns = () => (state.projects || []).flatMap((p) => p.runs.filter((r) => r.status === 'running').map((r) => ({ project: p, run: r })));
export const projectPorts = (id) => (state.ports || []).filter((x) => x.run?.projectId === id).map((x) => x.port).filter((v, i, a) => a.indexOf(v) === i);
export const isSystem = (p) => ['system', 'service', 'self'].includes(p.source);

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('toast.copied', { text }));
  } catch {
    toast(t('toast.noClipboard'), 'error');
  }
}

// ---------- dialog ----------

// content: extra nodes under the text; info: a single Close-style button, no Cancel.
export function openDialog({ title, text, ok, variant, input, content, info }) {
  const dialog = $('dialog');
  $('dialog-title').textContent = title;
  $('dialog-text').textContent = text || '';
  $('dialog-text').hidden = !text;
  $('dialog-extra').replaceChildren(...(content ? [content] : []));
  $('dialog-extra').hidden = !content;
  $('dialog-cancel').hidden = !!info;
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
export const confirmStop = (opts) => (prefs.confirm ? openDialog({ variant: 'error', ...opts }) : Promise.resolve(true));
