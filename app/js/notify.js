/* Wheekly — notify.js
   Local care reminders, and nothing else.

   No network, no push server, no third party: a reminder is computed on this
   device from the care model the app already has, shown by the browser's own
   notification API, and remembered in localStorage so the same care task
   never rings twice on the same local day.

   The rules, all decided here and testable without a DOM:
     1. the toggle is OFF until the person turns it on, in Settings;
     2. the permission is asked at that moment and at no other moment;
     3. one notification per care group still due, sober wording, the pigs
        named, no advice and no invented medical content;
     4. a task already sent today is not sent again;
     5. where the platform cannot show a notification (a browser tab on iOS),
        the toggle says so and stays off — never an error.

   Every side effect is injected (`deps`), so `tests/notifications.test.mjs`
   drives the real code paths with a stub instead of a browser. */
import { t } from './i18n/index.js';
import { taskTitle, normalizeNotifPrefs } from './model.js';

export const NOTIF_KEY = 'wheekly.notif';
export const NOTIF_TAG_PREFIX = 'wheekly-care-';

/* The shape lives in model.js (pure, no storage) so a backup and a stored pref
   can never disagree about what a valid reminder block is. */
export { normalizeNotifPrefs };

/** Stored prefs. A damaged value reads as "off", never as an exception. */
export function getNotifPrefs(storage = safeStorage()) {
  try {
    const raw = storage ? storage.getItem(NOTIF_KEY) : null;
    if (!raw) return normalizeNotifPrefs(null);
    return normalizeNotifPrefs(JSON.parse(raw));
  } catch {
    return normalizeNotifPrefs(null);
  }
}

/** Persist prefs, normalized, and return what was stored. */
export function setNotifPrefs(prefs, storage = safeStorage()) {
  const next = normalizeNotifPrefs(prefs);
  try { if (storage) storage.setItem(NOTIF_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
  return next;
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/**
 * Can this platform show a local notification?
 *   ok          both paths possible (page constructor or the service worker)
 *   ios-install a browser tab on iOS: web notifications only exist once the
 *               app is on the home screen, so the toggle explains the wait
 *   unsupported nothing to offer, the row stays but cannot be turned on
 */
export function notifSupport({
  hasNotificationApi = false, hasServiceWorker = false, isStandalone = false, isIOS = false,
} = {}) {
  if (isIOS && !isStandalone) return { state: 'ios-install' };
  if (!hasNotificationApi && !hasServiceWorker) return { state: 'unsupported' };
  return { state: 'ok' };
}

/** Feature detection against the real window, guarded for node. */
export function detectNotifSupport() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const isIOS = /iPad|iPhone|iPod/.test(String(nav.userAgent || ''))
    || (String(nav.platform || '') === 'MacIntel' && Number(nav.maxTouchPoints) > 1);
  const isStandalone = !!(nav.standalone === true
    || (typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(display-mode: standalone)').matches));
  return notifSupport({
    hasNotificationApi: typeof Notification !== 'undefined',
    hasServiceWorker: !!(nav.serviceWorker && nav.serviceWorker.controller),
    isStandalone,
    isIOS,
  });
}

/** "Pico", "Pico and Morticia", "Pico, Miso and Morticia". Names only. */
export function joinNames(names = [], lang = undefined) {
  const list = (names || []).map((n) => String(n == null ? '' : n).trim()).filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  const last = list[list.length - 1];
  const head = list.slice(0, -1).join(', ');
  return `${head}${t('notif.and', {}, lang)}${last}`;
}

/** The sober body: who, and how late. Never an instruction. */
export function reminderBody({ names = [], state = 'today', delta = 0 } = {}, lang = undefined) {
  const who = joinNames(names, lang);
  const n = Math.abs(Number(delta) || 0);
  const late = state === 'overdue';
  if (!who) return late ? t('notif.body_household_late', { n }, lang) : t('notif.body_household_today', {}, lang);
  return late
    ? t('notif.body_late', { names: who, n }, lang)
    : t('notif.body_today', { names: who }, lang);
}

/**
 * One reminder per care group still due now, in the order Today already uses.
 * A group shared by several pigs names only the pigs still due.
 */
export function careReminders(groups = [], lang = undefined) {
  const out = [];
  for (const group of groups || []) {
    if (!group || !group.task) continue;
    if (group.state !== 'overdue' && group.state !== 'today') continue;
    if (group.task.archivedAt) continue;
    const names = group.dueNames && group.dueNames.length
      ? group.dueNames
      : (group.shared ? (group.pigNames || []) : (group.rows || []).map((r) => r.pigName).filter(Boolean));
    out.push({
      taskId: String(group.task.id),
      date: '', /* filled by pendingReminders: one local day at a time */
      title: taskTitle(group.task, lang),
      body: reminderBody({ names, state: group.state, delta: group.delta }, lang),
      tag: `${NOTIF_TAG_PREFIX}${group.task.id}`,
    });
  }
  return out;
}

/** Drop what was already sent today; prune yesterday's records on the way. */
export function pendingReminders(reminders = [], prefs = normalizeNotifPrefs(null), today = '') {
  const clean = normalizeNotifPrefs(prefs);
  if (!clean.enabled) return [];
  const lastSent = {};
  for (const [taskId, date] of Object.entries(clean.lastSent)) {
    if (date === today) lastSent[taskId] = date;
  }
  return (reminders || [])
    .filter((r) => r && r.taskId && lastSent[r.taskId] !== today)
    .map((r) => ({ ...r, date: today }));
}

/** The prefs after these reminders went out: same toggle, today stamped. */
export function markSent(prefs, reminders = [], today = '') {
  const next = normalizeNotifPrefs(prefs);
  const lastSent = {};
  for (const [taskId, date] of Object.entries(next.lastSent)) {
    if (date === today) lastSent[taskId] = date;
  }
  for (const r of reminders || []) {
    if (r && r.taskId) lastSent[r.taskId] = today;
  }
  return { ...next, lastSent };
}

/**
 * Show one reminder. Chrome on Android refuses `new Notification()` from a
 * page, so the service worker registration is preferred whenever it exists;
 * the constructor is the fallback (desktop Chrome, Firefox, Safari).
 * @returns {Promise<boolean>} true when something was really shown
 */
export async function showReminder(reminder, deps = {}) {
  const options = {
    body: reminder.body,
    tag: reminder.tag,
    icon: './icons/icon-192.png',
    badge: './icons/favicon-32.png',
    /* A tap goes back to the app, on the screen that lists the care task. */
    data: { url: './#/care' },
  };
  try {
    const reg = deps.registration;
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(reminder.title, options);
      return true;
    }
    const Ctor = deps.Notification || (typeof Notification !== 'undefined' ? Notification : null);
    if (!Ctor) return false;
    if (Ctor.permission && Ctor.permission !== 'granted') return false;
    /* eslint-disable-next-line no-new */
    new Ctor(reminder.title, options);
    return true;
  } catch {
    /* A refused notification is not an app error: the log is untouched. */
    return false;
  }
}

/**
 * The whole mechanism, one call: compute, filter, show, stamp.
 * `groups` is the care model (groupCareRows output); `deps` carries the
 * storage, display function, today and language so tests drive it directly.
 * @returns {Promise<{shown: string[], prefs: object}>}
 */
export async function runCareReminders(groups, deps = {}) {
  const storage = deps.storage || safeStorage();
  const prefs = deps.prefs || getNotifPrefs(storage);
  const shown = [];
  if (!prefs.enabled) return { shown, prefs };
  const support = deps.support || detectNotifSupport();
  if (support.state !== 'ok') return { shown, prefs };
  const today = deps.today || localDay(deps.now);
  const due = pendingReminders(careReminders(groups, deps.lang), prefs, today);
  if (!due.length) return { shown, prefs };
  const display = deps.display || ((reminder) => showReminder(reminder, deps));
  const sent = [];
  for (const reminder of due) {
    /* One at a time on purpose: a refused or broken one must not stamp the
       others, and a display that throws is a failed reminder, not a crash. */
    let ok = false;
    try { ok = (await display(reminder)) === true; } catch { ok = false; }
    if (ok) { sent.push(reminder); shown.push(reminder.taskId); }
  }
  const next = sent.length ? setNotifPrefs(markSent(prefs, sent, today), storage) : prefs;
  return { shown, prefs: next };
}

/** Local calendar day, never the UTC one (one day back after midnight). */
export function localDay(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Ask the browser, once, when the person turns the toggle on. Never called at
 * start-up: a log that asks for a permission it has not been asked to use is
 * the opposite of calm. Resolves to the permission string.
 */
export async function requestNotifPermission(deps = {}) {
  const Ctor = deps.Notification || (typeof Notification !== 'undefined' ? Notification : null);
  if (!Ctor) return 'unsupported';
  if (Ctor.permission === 'granted') return 'granted';
  if (Ctor.permission === 'denied') return 'denied';
  try { return await Ctor.requestPermission(); } catch { return 'denied'; }
}

/** Turn the reminders on: ask, then persist only what the browser allowed. */
export async function enableNotifs(deps = {}) {
  const storage = deps.storage || safeStorage();
  const support = deps.support || detectNotifSupport();
  if (support.state !== 'ok') return { enabled: false, outcome: support.state };
  const permission = await requestNotifPermission(deps);
  if (permission !== 'granted') {
    setNotifPrefs({ ...getNotifPrefs(storage), enabled: false }, storage);
    return { enabled: false, outcome: permission };
  }
  const prefs = setNotifPrefs({ ...getNotifPrefs(storage), enabled: true }, storage);
  return { enabled: true, outcome: 'granted', prefs };
}

/** Turn them off: keep the day stamps, so turning them back on is not a flood. */
export function disableNotifs(storage = safeStorage()) {
  return setNotifPrefs({ ...getNotifPrefs(storage), enabled: false }, storage);
}
