'use strict';
// Translations and locale-aware formatting. Messages live in /locales/<lang>.json; a value is a
// string or an object of plural forms ({ one, few, many, other }) chosen with Intl.PluralRules,
// plus optional exact forms such as "=0".
// Placeholders look like {name}; numbers passed as params are formatted for the language.

const LANGS = {
  en: 'English',
  tr: 'Türkçe',
  'zh-CN': '简体中文',
  ja: '日本語',
  es: 'Español',
  fr: 'Français',
  ru: 'Русский',
  'pt-BR': 'Português (Brasil)',
};

const i18n = { lang: 'en', dict: {}, fallback: {}, plural: new Intl.PluralRules('en') };

function detectLang() {
  try {
    const saved = localStorage.getItem('localhub-lang');
    if (saved && LANGS[saved]) return saved;
  } catch { /* storage unavailable */ }
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    if (LANGS[tag]) return tag;
    const base = tag.toLowerCase().split('-')[0];
    const match = Object.keys(LANGS).find((l) => l.toLowerCase().split('-')[0] === base);
    if (match) return match;
  }
  return 'en';
}

async function fetchLocale(lang) {
  const res = await fetch(`/locales/${lang}.json`);
  if (!res.ok) throw new Error(`Missing locale ${lang}`);
  return res.json();
}

async function loadLang(lang) {
  if (!LANGS[lang]) lang = 'en';
  if (!Object.keys(i18n.fallback).length) i18n.fallback = await fetchLocale('en');
  i18n.dict = lang === 'en' ? i18n.fallback : await fetchLocale(lang).catch(() => i18n.fallback);
  i18n.lang = lang;
  i18n.plural = new Intl.PluralRules(lang);
  document.documentElement.lang = lang;
}

function t(key, params = {}) {
  let v = i18n.dict[key] ?? i18n.fallback[key] ?? key;
  if (typeof v === 'object') {
    const n = params.count ?? 0;
    v = v[`=${n}`] ?? v[i18n.plural.select(n)] ?? v.other; // "=0" etc. for exact counts
  }
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in params ? (typeof params[k] === 'number' ? fmtNum(params[k]) : String(params[k])) : m));
}

const fmtNum = (n, opts) => new Intl.NumberFormat(i18n.lang, opts).format(n);
const fmtUnit = (n, unit, digits = 0) => fmtNum(n, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: digits });

function fmtBytes(n) {
  if (n == null) return '—';
  if (n >= 2 ** 40) return fmtUnit(n / 2 ** 40, 'terabyte', 1);
  if (n >= 2 ** 30) return fmtUnit(n / 2 ** 30, 'gigabyte', 1);
  return fmtUnit(Math.round(n / 2 ** 20), 'megabyte');
}

function fmtDuration(s) {
  if (s == null) return '—';
  if (s < 60) return fmtUnit(s, 'second');
  if (s < 3600) return fmtUnit(Math.floor(s / 60), 'minute');
  if (s < 86400) return `${fmtUnit(Math.floor(s / 3600), 'hour')} ${fmtUnit(Math.floor((s % 3600) / 60), 'minute')}`;
  return `${fmtUnit(Math.floor(s / 86400), 'day')} ${fmtUnit(Math.floor((s % 86400) / 3600), 'hour')}`;
}

function fmtRelative(ms) {
  const s = Math.round((ms - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(i18n.lang, { numeric: 'auto', style: 'short' });
  if (Math.abs(s) < 60) return rtf.format(s, 'second');
  if (Math.abs(s) < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (Math.abs(s) < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}

const fmtTime = (ms) => new Date(ms).toLocaleTimeString(i18n.lang);
