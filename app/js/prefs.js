/* Wheekly — prefs.js
   Small local preferences that are not part of the database: currency and
   density. Theme lives in theme.js, the backup date in localStorage too. */
import { CURRENCIES, defaultCurrency, normalizeCalendarPrefs } from './model.js';
import { getLocale } from './i18n/index.js';

const KEY = 'wheekly.currency';
const DENSITY_KEY = 'wheekly.density';
const CALENDAR_KEY = 'wheekly.calendar';
/* Care reminders keep their own module (js/notify.js): same storage, but the
   permission and the day stamps belong together. */
export const DENSITIES = ['comfortable', 'compact'];

export function getCurrency() {
  try {
    const saved = localStorage.getItem(KEY);
    if (CURRENCIES.includes(saved)) return saved;
  } catch { /* storage blocked */ }
  return defaultCurrency(getLocale());
}

export function setCurrency(code) {
  if (!CURRENCIES.includes(code)) return getCurrency();
  try { localStorage.setItem(KEY, code); } catch { /* storage blocked */ }
  return code;
}

/** "comfortable" | "compact" — applied on <html data-density> before paint. */
export function getDensity() {
  try {
    const saved = localStorage.getItem(DENSITY_KEY);
    if (DENSITIES.includes(saved)) return saved;
  } catch { /* storage blocked */ }
  return 'comfortable';
}

/** Calendar export choices; a damaged or old value falls back to all-on. */
export function getCalendarPrefs() {
  try {
    const raw = localStorage.getItem(CALENDAR_KEY);
    return normalizeCalendarPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeCalendarPrefs(null);
  }
}

export function setCalendarPrefs(prefs) {
  const next = normalizeCalendarPrefs(prefs);
  try { localStorage.setItem(CALENDAR_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
  return next;
}

export function setDensity(value) {
  const next = DENSITIES.includes(value) ? value : 'comfortable';
  try { localStorage.setItem(DENSITY_KEY, next); } catch { /* storage blocked */ }
  if (typeof document !== 'undefined') document.documentElement.dataset.density = next;
  return next;
}
