/* Wheekly — i18n
   Tiny, dependency-free translation layer. English is the default whatever the
   phone's language is; "system" is an explicit opt-in. No DOM here except the
   guarded <html lang> update in applyLang, so this module also runs under
   `node --test`. All output is plain text: callers escape it for HTML. */
import { DICT } from './dict.js';

export const LANGS = ['fr', 'en'];
export const PREFS = ['fr', 'en', 'system'];
export const LANG_KEY = 'wheekly.lang';
const DEFAULT_LANG = 'en';

/* en-GB, not en-US: dates read day-month ("12 Jan 2026") and the clock stays
   24-hour, like the French UI it replaces. */
const TAGS = { fr: 'fr-FR', en: 'en-GB' };
const pluralRules = new Map();

/** Stored preference: 'fr' | 'en' | 'system'. Defaults to English. */
export function getLangPref() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (PREFS.includes(saved)) return saved;
  } catch { /* storage blocked: English, as intended */ }
  return DEFAULT_LANG;
}

/** True only when a language was really chosen and saved on this device. */
export function hasLangPref() {
  try { return PREFS.includes(localStorage.getItem(LANG_KEY)); } catch { return false; }
}

function systemLang() {
  try {
    const list = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    return list.some((tag) => /^fr\b/i.test(String(tag || ''))) ? 'fr' : 'en';
  } catch { return DEFAULT_LANG; }
}

/** Turn a preference into a concrete language. */
export function resolveLang(pref = getLangPref()) {
  if (pref === 'system') return systemLang();
  return pref === 'fr' ? 'fr' : DEFAULT_LANG;
}

let active = null;

/** The concrete language in use right now. */
export function getLocale() {
  if (!active) active = resolveLang();
  return active;
}

/** Force the active language (tests, or before the first render). */
export function setLocale(lang) {
  active = lang === 'fr' ? 'fr' : DEFAULT_LANG;
  return active;
}

/** BCP-47 tag for Intl and <html lang>. */
export function localeTag(lang = getLocale()) {
  return TAGS[lang] || TAGS[DEFAULT_LANG];
}

/** Persist a preference and switch the active language. Returns the language. */
export function setLang(pref) {
  const next = PREFS.includes(pref) ? pref : DEFAULT_LANG;
  try { localStorage.setItem(LANG_KEY, next); } catch { /* storage blocked */ }
  return setLocale(resolveLang(next));
}

/** Update <html lang> and the document title; guarded for node/tests. */
export function applyLang(lang = getLocale()) {
  if (typeof document === 'undefined' || !document.documentElement) return lang;
  document.documentElement.lang = localeTag(lang);
  document.documentElement.setAttribute('data-lang', lang);
  document.title = t('app.title', {}, lang);
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('app.description', {}, lang));
  return lang;
}

function rulesFor(lang) {
  let rules = pluralRules.get(lang);
  if (!rules) {
    try { rules = new Intl.PluralRules(localeTag(lang)); } catch { rules = null; }
    pluralRules.set(lang, rules);
  }
  return rules;
}

function pickPlural(entry, n, lang) {
  /* French reads "aucun" for zero, not the singular the CLDR rule would pick.
     English keeps its own rule: 0 is plural ("0 days late"). */
  if (Number(n) === 0 && lang === 'fr' && entry.zero != null) return entry.zero;
  const rules = rulesFor(lang);
  let category = 'other';
  if (rules) {
    try { category = rules.select(Number(n) || 0); } catch { category = 'other'; }
  }
  return entry[category] ?? entry.other ?? entry.one ?? '';
}

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Translate `key` with `params`. Plural values pick their form with
 * Intl.PluralRules on params.n. Unknown keys fall back to English, then to the
 * key itself so a missing string is obvious in tests rather than invisible.
 */
export function t(key, params = {}, lang = getLocale()) {
  const table = DICT[lang] || DICT.en;
  let entry = table[key];
  if (entry == null) entry = DICT.en[key];
  if (entry == null) return key;
  if (typeof entry === 'object') entry = pickPlural(entry, params && params.n, lang);
  return String(entry).replace(PLACEHOLDER, (match, name) => (
    params && params[name] != null ? String(params[name]) : match
  ));
}

/** Does the active language (or English) define this key? */
export function hasKey(key, lang = getLocale()) {
  return (DICT[lang] && DICT[lang][key] != null) || DICT.en[key] != null;
}

/** Sorted key list, for parity tests and audits. */
export function keysOf(lang) {
  return Object.keys(DICT[lang] || {});
}

/** Locale-aware number (thin or narrow no-break space in French). */
export function num(n, lang = getLocale()) {
  const value = Number(n);
  if (!Number.isFinite(value)) return '';
  try { return new Intl.NumberFormat(localeTag(lang)).format(value); } catch { return String(value); }
}

/** Intl label used for a stored language preference in the Settings card. */
export function langLabel(pref) {
  return t(`settings.lang.${pref === 'system' ? 'system' : pref === 'en' ? 'en' : 'fr'}`);
}
