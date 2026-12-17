/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, PAGES, PAGE_ICONS, el, icon, isSystem, state, urlFor } from './core.js';
import { openFolder, restartScript, runScript, stopScript } from './projects.js';
import { canPhone, killPort, openOnPhone } from './ports.js';
import { openShareDialog } from './shares.js';
import { refreshAll, selectPage, setLang, setTheme, toggleCollapsed } from '../app.js';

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
    if (canPhone(p) && !p.userProtected && !p.protected) cmds.push({ text: t('shares.shareOf', { name: p.project?.name || `:${p.port}` }), group: p.name || t('ports.title'), iconName: 'share', run: () => openShareDialog(p.run ? { projectId: p.run.projectId } : { port: p.port }) });
    if (canPhone(p)) cmds.push({ text: t('ports.phoneOf', { name: p.project?.name || `:${p.port}` }), group: p.name || t('ports.title'), iconName: 'phone', run: () => openOnPhone(p) });
    if (!p.protected) cmds.push({ text: t('action.stopProcessOn', { port: String(p.port) }), group: p.name || t('ports.title'), iconName: 'stop', run: () => killPort(p) });
  }
  for (const v of ['auto', 'light', 'dark']) cmds.push({ text: t('palette.theme', { theme: t(`theme.${v}`) }), group: t('settings.theme'), iconName: v === 'auto' ? 'monitor' : v === 'light' ? 'sun' : 'moon', run: () => setTheme(v) });
  for (const [code, name] of Object.entries(LANGS)) cmds.push({ text: name, group: t('settings.language'), iconName: 'command', run: () => setLang(code) });
  cmds.push({ text: t('palette.toggleSidebar'), group: t('palette.general'), iconName: 'chevronLeft', run: toggleCollapsed });
  return cmds;
}

export const palette = { items: [], index: 0 };

export function openPalette() {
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
