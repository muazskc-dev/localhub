// Translations for the terminal UI. Messages come from the web panel's locale files
// (public/locales/<lang>.json, "tui.*" keys), so both share one set of translations.
// A value is a string or plural forms ({ one, few, many, other }); placeholders look like {name}.
import fs from 'node:fs';
import path from 'node:path';
import { configDir } from '../config.js';

export const LANGS = { en: 'English', tr: 'Türkçe', 'zh-CN': '简体中文', ja: '日本語', es: 'Español', fr: 'Français', ru: 'Русский', 'pt-BR': 'Português (Brasil)' };
const DIR = path.join(import.meta.dirname, '..', '..', 'public', 'locales');
const PREFS = () => path.join(configDir(), 'tui.json');

const read = (lang) => JSON.parse(fs.readFileSync(path.join(DIR, `${lang}.json`), 'utf8'));
const fallback = read('en');
const i18n = { lang: 'en', dict: fallback, plural: new Intl.PluralRules('en'), number: new Intl.NumberFormat('en') };

// "tr_TR.UTF-8", "pt-BR", "zh_CN" -> a supported language, or null.
export function match(tag) {
  if (!tag) return null;
  const norm = String(tag).split('.')[0].replace('_', '-');
  const exact = Object.keys(LANGS).find((l) => l.toLowerCase() === norm.toLowerCase());
  if (exact) return exact;
  const base = norm.toLowerCase().split('-')[0];
  return Object.keys(LANGS).find((l) => l.toLowerCase().split('-')[0] === base) ?? null;
}

function saved() {
  try {
    return JSON.parse(fs.readFileSync(PREFS(), 'utf8')).lang;
  } catch {
    return null;
  }
}

// --lang flag, then the last choice made in the terminal UI, then the system locale.
export function detectLang(flag) {
  const env = process.env;
  return match(flag) || match(saved()) || match(env.LC_ALL) || match(env.LC_MESSAGES) || match(env.LANG) ||
    match(Intl.DateTimeFormat().resolvedOptions().locale) || 'en';
}

export function setLang(lang) {
  if (!LANGS[lang]) lang = 'en';
  i18n.dict = lang === 'en' ? fallback : read(lang);
  i18n.lang = lang;
  i18n.plural = new Intl.PluralRules(lang);
  i18n.number = new Intl.NumberFormat(lang);
}

export const currentLang = () => i18n.lang;

// Remembers the choice for the next start; failing to write it only loses the preference.
export function saveLang(lang) {
  try {
    fs.mkdirSync(configDir(), { recursive: true });
    fs.writeFileSync(PREFS(), JSON.stringify({ lang }));
  } catch { /* read-only config dir */ }
}

export function t(key, params = {}) {
  let v = i18n.dict[key] ?? fallback[key] ?? key;
  if (typeof v === 'object') {
    const n = params.count ?? 0;
    v = v[`=${n}`] ?? v[i18n.plural.select(n)] ?? v.other;
  }
  // Only counts get grouping (1,234); ports and PIDs stay as they are.
  return v.replace(/\{(\w+)\}/g, (m, k) => (k in params ? (k === 'count' ? i18n.number.format(params[k]) : String(params[k])) : m));
}
