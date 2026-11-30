/* Wheekly — prefs.js
   Small local preferences that are not part of the database: currency and
   density. Theme lives in theme.js, the backup date in localStorage too. */
import { CURRENCIES, defaultCurrency } from './model.js';
import { getLocale } from './i18n/index.js';

const KEY = 'wheekly.currency';
const DENSITY_KEY = 'wheekly.density';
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

export function setDensity(value) {
  const next = DENSITIES.includes(value) ? value : 'comfortable';
  try { localStorage.setItem(DENSITY_KEY, next); } catch { /* storage blocked */ }
  if (typeof document !== 'undefined') document.documentElement.dataset.density = next;
  return next;
}
