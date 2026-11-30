/* Wheekly — prefs.js
   Small local preferences that are not part of the database: currency.
   Theme lives in theme.js, the backup date in localStorage too. */
import { CURRENCIES, defaultCurrency } from './model.js';

const KEY = 'wheekly.currency';

export function getCurrency() {
  try {
    const saved = localStorage.getItem(KEY);
    if (CURRENCIES.includes(saved)) return saved;
  } catch { /* storage blocked */ }
  return defaultCurrency((navigator && navigator.language) || '');
}

export function setCurrency(code) {
  if (!CURRENCIES.includes(code)) return getCurrency();
  try { localStorage.setItem(KEY, code); } catch { /* storage blocked */ }
  return code;
}
