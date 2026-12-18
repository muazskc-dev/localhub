/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, button, copyText, dot, el, icon, iconButton, matches, prefs, projectById, runKey, setPref, state, toast } from './core.js';
import { restartScript, stopScript } from './projects.js';

// ---------- output dock ----------

const ANSI_CLASS = { 1: 'ansi-bold', 31: 'ansi-red', 91: 'ansi-red', 32: 'ansi-green', 92: 'ansi-green', 33: 'ansi-yellow', 93: 'ansi-yellow', 34: 'ansi-blue', 94: 'ansi-blue', 36: 'ansi-blue', 96: 'ansi-blue', 90: 'ansi-gray', 2: 'ansi-gray' };
export const MAX_LOG_LINES = 1000;

// "src/app.ts:12:5", "C:\\app\\main.py:40" or "src/x.ts(4,5)" in a line of output: a source file and its line.
// Not inside a longer word or a URL ("localhost:3000/app.js:1" is no file).
export const FILE_REF = /(?<![\w:/\\.@+-])((?:[A-Za-z]:)?[\w.\/\\@+-]+\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|go|rs|rb|php|css|scss|less|html|json|ya?ml|toml|md|mdx|prisma|sql))(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))/g; // file:12:5, or tsc's file(12,5)

export function logLine(line, filter) {
  const div = el('div', { class: `log-${line.stream}` });
  let classes = [];
  const span = (text) => (classes.length ? el('span', { class: classes.join(' '), text }) : text);
  const addText = (text) => {
    if (!filter) {
      // File references open the editor at that line (see the dock's click handler).
      let at = 0;
      for (const m of text.matchAll(FILE_REF)) {
        if (m.index > at) div.append(span(text.slice(at, m.index)));
        div.append(el('a', { class: `file-ref ${classes.join(' ')}`, href: '#', text: m[0], 'data-file': m[1], 'data-line': m[2] ?? m[4], 'data-col': m[3] ?? m[5] ?? '1' }));
        at = m.index + m[0].length;
      }
      if (at < text.length) div.append(span(text.slice(at)));
      return;
    }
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

export const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');

export async function openLog(id, script) {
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

export function closeLog(key) {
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

export function renderDock() {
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
  $('dock-tools').replaceChildren(...[ // replaceChildren would print a false as text
    filterInput,
    run?.status === 'running' && iconButton('restart', t('action.restartScript', { script: tab.script, project: p.name }), () => restartScript(p, tab.script)),
    run?.status === 'running' && iconButton('stop', t('action.stopScript', { script: tab.script, project: p.name }), () => stopScript(p, tab.script), { tone: 'danger' }),
    iconButton('follow', t('dock.follow'), () => { state.dock.follow = !state.dock.follow; renderDock(); scrollDock(); }, { pressed: state.dock.follow }),
    iconButton('copy', t('dock.copy'), () => copyText((state.logs.get(active) || []).map((l) => plain(l.text)).join('\n'))),
    iconButton('trash', t('dock.clear'), () => { state.logs.set(active, []); renderDockBody(); }),
    iconButton(prefs.dockMinimized ? 'chevronUp' : 'chevronDown', t(prefs.dockMinimized ? 'dock.expand' : 'dock.minimize'), () => { setPref('dockMinimized', !prefs.dockMinimized); renderDock(); scrollDock(true); }),
    iconButton('x', t('dock.closeAll'), () => { state.dock.tabs = []; state.logs.clear(); state.dock.active = null; renderDock(); }),
  ].filter(Boolean));
  $('dock-body').setAttribute('aria-label', t('dock.title'));
  if (state.dock.shown !== active) renderDockBody();
}

// One listener for every file reference in the output: opens it in the editor chosen in Settings.
let fileClicks = false;
function bindFileRefs() {
  if (fileClicks) return;
  fileClicks = true;
  $('dock-body').addEventListener('click', async (e) => {
    const a = /** @type {HTMLElement} */ (e.target).closest('.file-ref');
    const tab = state.dock.tabs.find((x) => x.key === state.dock.active);
    if (!a || !tab) return;
    e.preventDefault();
    try {
      await api('POST', '/api/projects/editor', { id: tab.id, file: a.dataset.file, line: Number(a.dataset.line), col: Number(a.dataset.col) });
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function renderDockBody() {
  bindFileRefs();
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
