/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, el, keepFocus, openDialog, pageHead, runningRuns, state, toast } from './core.js';

// ---------- updates and release notes ----------

export async function loadUpdates() {
  try {
    state.updates = await api('GET', '/api/updates');
  } catch { /* the page shows what it has */ }
}

/** An update waits: a newer version to install, or one installed that a restart would start. */
export const updateWaiting = () => !!(state.updates?.available || state.updates?.installed);

export async function checkNow() {
  try {
    state.updates = { ...state.updates, ...(await api('POST', '/api/updates/check')) };
    if (!state.updates.available && !state.updates.error) toast(t('updates.upToDate'));
  } catch (err) {
    toast(err.message, 'error');
  }
  renderUpdates();
}

// "Update now": install, then restart into the new version (asking first when scripts run).
export async function updateNow() {
  const u = state.updates;
  const running = runningRuns().length;
  if (u.canRestart && running && !(await openDialog({ title: t('updates.confirmTitle', { version: u.latest }), text: t('updates.confirmText', { count: running }), ok: t('updates.updateNow') }))) return;
  state.updateLines = [];
  try {
    if (!u.installed) state.updates = { ...state.updates, ...(await api('POST', '/api/updates/install')) };
    await restartNow();
  } catch (err) {
    toast(err.message, 'error');
  }
  renderUpdates();
}

export async function restartNow() {
  if (!state.updates.canRestart) return toast(t('updates.restartYourself', { version: state.updates.installed }), 'info');
  await api('POST', '/api/updates/restart');
  state.updates = { ...state.updates, restarting: true };
  toast(t('updates.restarting'));
  renderUpdates(); // the page reloads itself when the new version answers
}

// Inline markdown of the changelog: **bold**, `code` and [links](https://...), built as nodes.
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/).filter(Boolean).map((part) => {
    if (part.startsWith('**')) return el('strong', { text: part.slice(2, -2) });
    if (part.startsWith('`')) return el('code', { text: part.slice(1, -1) });
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) return /^https?:\/\//.test(link[2]) ? el('a', { href: link[2], target: '_blank', rel: 'noopener noreferrer', text: link[1] }) : document.createTextNode(link[1]);
    return document.createTextNode(part);
  });
}

const SECTIONS = ['added', 'changed', 'fixed', 'removed', 'security', 'deprecated'];
const sectionTitle = (title) => (SECTIONS.includes(title.toLowerCase()) ? t(`updates.section.${title.toLowerCase()}`) : title);

function release(r, { open = false, current = false } = {}) {
  const date = r.date ? new Date(`${r.date}T12:00:00`).toLocaleDateString(i18n.lang, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  return el('details', { class: 'release', open },
    el('summary', {}, el('span', { class: 'release-version mono', text: `v${r.version}` }), date && el('span', { class: 'small muted', text: date }), current && badge(t('updates.current'), 'green')),
    r.sections.map((s) => el('div', { class: 'release-section' },
      el('h4', { text: sectionTitle(s.title) }),
      el('ul', {}, s.items.map((item) => el('li', { class: item.level ? 'sub' : null }, inline(item.text)))))));
}

function statusCard(u) {
  const rows = [];
  if (u.restarting) rows.push(el('p', { text: t('updates.restarting') }));
  else if (u.installing) {
    rows.push(el('p', { 'aria-live': 'polite', text: t('updates.installing', { version: u.latest }) }));
    if (state.updateLines?.length) rows.push(el('pre', { class: 'update-log mono small', text: state.updateLines.slice(-8).join('\n') }));
  } else if (u.installed) {
    rows.push(el('p', { text: t('updates.installed', { version: u.installed }) }),
      el('div', { class: 'row' }, button(t('updates.restartNow'), restartNow, { variant: 'primary', iconName: 'refresh' })));
  } else if (u.available) {
    rows.push(el('p', {}, el('strong', { text: t('updates.available', { version: u.latest }) })));
    if (u.command) rows.push(el('div', { class: 'row' }, button(t('updates.updateNow'), updateNow, { variant: 'primary', iconName: 'download' })));
    else rows.push(el('p', { class: 'small', text: t(`updates.manual.${['npx', 'git'].includes(u.method) ? u.method : 'unknown'}`) }));
  } else if (u.checks === false) rows.push(el('p', { class: 'small', text: t('updates.checksOff') }));
  else rows.push(el('p', { text: u.latest ? t('updates.latestInstalled') : t('updates.notChecked') }));
  if (u.error && !u.installing) rows.push(el('p', { class: 'small error-text', text: u.error }));
  if (u.checks !== false && !u.installing && !u.restarting) {
    rows.push(el('div', { class: 'row gap-top' },
      button(t('updates.checkNow'), checkNow, { variant: 'tertiary', iconName: 'refresh' }),
      u.checkedAt && el('span', { class: 'small muted', text: t('updates.checked', { when: fmtRelative(u.checkedAt) }) })));
  }
  rows.push(el('p', { class: 'small muted', text: t(u.autoUpdate ? 'updates.autoOn' : 'updates.autoOff') }));
  return el('section', { class: 'card card-body' },
    el('div', { class: 'row' }, el('h3', { text: `LocalHub v${u.current}` }), u.available && !u.installed && badge(t('updates.new'), 'blue')), rows);
}

export function renderUpdates() {
  const page = $('page-updates');
  if (state.updates === undefined) {
    state.updates = null;
    loadUpdates().then(renderUpdates);
  }
  const u = state.updates;
  if (!u) return page.replaceChildren(pageHead(t('updates.title'), t('updates.lede')), el('div', { class: 'card card-body', 'aria-busy': 'true' }, el('div', { class: 'skeleton' })));
  const coming = (u.notes || []).filter((r) => !u.releases.some((x) => x.version === r.version));
  keepFocus(page, () => page.replaceChildren(...[
    pageHead(t('updates.title'), t('updates.lede')),
    statusCard(u),
    coming.length && el('section', { class: 'card card-body' }, el('h3', { text: t('updates.whatsNew', { version: u.latest }) }), coming.map((r) => release(r, { open: true }))),
    el('section', { class: 'card card-body' }, el('h3', { text: t('updates.history') }),
      u.releases.map((r, i) => release(r, { open: i === 0, current: r.version === u.current }))),
  ].filter(Boolean)));
}
