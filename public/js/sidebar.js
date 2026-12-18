/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, dot, el, keepFocus, projectPorts, state } from './core.js';
import { mainPort } from './projects.js';

// ---------- the projects as tabs in the top bar ----------

/** A project's state: running (some script runs), failed (its last run exited with an error), stopped. */
export function projectState(p) {
  if (p.runs.some((r) => r.status === 'running')) return 'running';
  if (state.failures.some((f) => f.projectId === p.id) || p.runs.some((r) => r.status !== 'running' && r.exitCode && !r.stopped)) return 'failed';
  return 'stopped';
}

const TONE = { running: 'green', failed: 'red', stopped: null };

let drawn = '';
export function renderSidebar() {
  const list = state.projects || [];
  const states = new Map(list.map((p) => [p.id, projectState(p)]));
  const port = (p) => states.get(p.id) === 'running' && (mainPort(p)?.port ?? projectPorts(p.id)[0]);
  // Drawn on every refresh; rebuilt only when what it shows changed, so hover and focus stay put.
  const key = JSON.stringify([i18n.lang, state.focusProject, !!state.projects, list.map((p) => [p.id, p.name, states.get(p.id), port(p)])]);
  if (key === drawn) return;
  drawn = key;
  const shown = [...list].sort((a, b) => Number(states.get(b.id) === 'running') - Number(states.get(a.id) === 'running') || a.name.localeCompare(b.name));
  keepFocus($('side-list'), () => $('side-list').replaceChildren(...(!state.projects ? []
    : !shown.length ? [el('span', { class: 'ptabs-empty', text: t('side.empty') })]
      : shown.map((p) => el('button', {
        type: 'button', class: 'ptab', 'data-state': states.get(p.id), 'aria-current': state.focusProject === p.id ? 'true' : null,
        title: `${p.name} · ${t(`side.filter.${states.get(p.id)}`)}\n${p.path}`, on: { click: () => openProject(p.id) },
      }, dot(TONE[states.get(p.id)]), el('span', { class: 'ptab-name', text: p.name }), port(p) && el('span', { class: 'ptab-port', text: `:${port(p)}` }))))));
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
