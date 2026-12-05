/* Wheekly — update.js
   Pure decision helpers for the service-worker update banner. Keeping them
   out of main.js makes the rule testable without a browser: a new worker must
   never take over (and never reload) under an open form. */

/**
 * Show the "an update is ready" line only when this page was already
 * controlled (not a first visit) and a new worker is installed and waiting.
 */
export function shouldAnnounceUpdate({ hadController, waiting }) {
  return !!(hadController && waiting);
}

/**
 * What a banner tap does:
 * - 'reload' — no sheet open, reload straight away;
 * - 'close-then-reload' — a sheet is open but untouched, close it first;
 * - 'ask' — the sheet has unsaved edits, ask before throwing them away.
 */
export function reloadPlan({ hasSheet, dirty }) {
  if (!hasSheet) return 'reload';
  return dirty ? 'ask' : 'close-then-reload';
}
