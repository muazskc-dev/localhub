/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, el, keepFocus, projectPorts, state } from './core.js';
import { mainPort } from './projects.js';

// ---------- the project list on the left ----------

/** A project's state: running (some script runs), failed (its last run exited with an error), stopped. */
export function projectState(p) {
  if (p.runs.some((r) => r.status === 'running')) return 'running';
  if (state.failures.some((f) => f.projectId === p.id) || p.runs.some((r) => r.status !== 'running' && r.exitCode && !r.stopped)) return 'failed';
  return 'stopped';
}

const CHIPS = ['all', 'running', 'stopped', 'failed'];
const TAG = { running: 'UP', stopped: 'DOWN', failed: 'ERR' };

let drawn = '';
export function renderSidebar() {
  const list = state.projects || [];
  const states = new Map(list.map((p) => [p.id, projectState(p)]));
  // Drawn on every refresh; rebuilt only when what it shows changed, so hover and focus stay put.
  const key = JSON.stringify([i18n.lang, state.sideFilter, $('side-filter').value, state.focusProject, !!state.projects,
    list.map((p) => [p.id, p.name, states.get(p.id), states.get(p.id) === 'running' && (mainPort(p)?.port ?? projectPorts(p.id)[0])])]);
  if (key === drawn) return;
  drawn = key;
  const count = (c) => (c === 'all' ? list.length : [...states.values()].filter((s) => s === c).length);
  const chip = state.sideFilter ?? 'all';
  $('side-chips').replaceChildren(...CHIPS.map((c) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(c === chip), on: { click: () => { state.sideFilter = c; renderSidebar(); } },
  }, t(`side.filter.${c}`), el('span', { class: 'chip-count', text: fmtNum(count(c)) }))));

  const q = $('side-filter').value.trim().toLowerCase();
  const shown = list.filter((p) => (chip === 'all' || states.get(p.id) === chip) && (!q || p.name.toLowerCase().includes(q)))
    .sort((a, b) => (states.get(a.id) === 'running' ? 0 : 1) - (states.get(b.id) === 'running' ? 0 : 1) || a.name.localeCompare(b.name));
  keepFocus($('side-list'), () => $('side-list').replaceChildren(...(!state.projects ? [el('p', { class: 'side-empty', text: t('status.loading') })]
    : !shown.length ? [el('p', { class: 'side-empty', text: t(list.length ? 'side.noMatch' : 'side.empty') })]
      : shown.map((p) => {
        const s = states.get(p.id);
        const port = s === 'running' ? (mainPort(p)?.port ?? projectPorts(p.id)[0]) : null;
        return el('button', {
          type: 'button', class: 'side-item', 'data-state': s, 'aria-current': state.focusProject === p.id ? 'true' : null,
          title: p.path, on: { click: () => openProject(p.id) },
        }, el('span', { class: 'side-tag', text: TAG[s] }), el('span', { class: 'side-name', text: p.name }),
        el('span', { class: 'side-port', text: port ? `:${port}` : '' }));
      }))));
}

let selectPageRef = null;
export const bindSelectPage = (fn) => { selectPageRef = fn; };

// Shows the project on the Projects page, scrolled into view and highlighted for a moment.
export function openProject(id) {
  state.focusProject = id;
  state.scrollToProject = id;
  state.projectFilter = 'all';
  selectPageRef?.('projects');
  renderSidebar();
}
