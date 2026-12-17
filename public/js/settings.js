/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, copyText, el, icon, iconButton, keepFocus, pageHead, prefs, segmented, setPref, state } from './core.js';
import { check } from './ports.js';
import { applyCollapsed, currentTheme, renderNav, schedulePoll, setLang, setTheme } from '../app.js';

// ---------- settings ----------

export function renderSettings() {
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
        setting('settings.showSystem', 'settings.showSystemHint', toggle('showSystem', t('settings.showSystem'), renderNav)),
      setting('settings.notify', 'settings.notifyHint', toggle('notify', t('settings.notify'), () => {
        if (prefs.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      }))),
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
