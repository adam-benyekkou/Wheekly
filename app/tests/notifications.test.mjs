/* Wheekly — local care reminders
   No browser and no network: the module takes its side effects as arguments,
   so these tests drive the real code with a stub storage, a stub display and
   a stub Notification. What is pinned here is what the brief asks for:
   prefs normalisation, the one-per-local-day rule, the sober wording of a
   title and a body, "toggle off = zero notification", the backup round-trip
   of the block, and the feature detection that keeps iOS a calm explanation
   instead of an error. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import { installEnv } from './helpers/env.mjs';

installEnv();

const { setLocale, t } = await import('../js/i18n/index.js');
const { DICT } = await import('../js/i18n/dict.js');
const { normalizeNotifPrefs, normalizeBackupSettings } = await import('../js/model.js');
const {
  normalizeNotifPrefs: notifShape, getNotifPrefs, setNotifPrefs, NOTIF_KEY,
  careReminders, pendingReminders, markSent, reminderBody, joinNames, localDay,
  notifSupport, runCareReminders, enableNotifs, disableNotifs, showReminder,
} = await import('../js/notify.js');

/* A storage with no DOM around it. */
function mem(prefs) {
  const map = new Map();
  if (prefs !== undefined) map.set(NOTIF_KEY, JSON.stringify(prefs));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => map,
  };
}

/* A care group as groupCareRows builds it, trimmed to what reminders read. */
const group = (over = {}) => ({
  task: { id: 'task-vit', name: 'Vitamin C', nameKey: 'vitamin_c', scope: 'pigs', pigIds: ['pig-1', 'pig-2'] },
  rows: [
    { pigId: 'pig-1', pigName: 'Pico', state: 'overdue', delta: -3 },
    { pigId: 'pig-2', pigName: 'Morticia', state: 'today', delta: 0 },
  ],
  state: 'overdue',
  delta: -3,
  shared: true,
  due: [{ pigId: 'pig-1', pigName: 'Pico', state: 'overdue', delta: -3 }],
  dueNames: ['Pico'],
  ...over,
});

/* ---------------------------------------------------------------- */
/* prefs                                                             */
/* ---------------------------------------------------------------- */

test('a missing, damaged or hostile prefs value reads as off', () => {
  for (const raw of [null, undefined, 'yes', 42, [], [1, 2], { enabled: 'true' }]) {
    assert.deepEqual(normalizeNotifPrefs(raw), { enabled: false, lastSent: {} });
  }
  assert.deepEqual(normalizeNotifPrefs({ enabled: true, lastSent: null }), { enabled: true, lastSent: {} });
});

test('only a real local day is kept, and only a string task id', () => {
  const clean = normalizeNotifPrefs({
    enabled: true,
    lastSent: {
      'task-a': '2026-12-05',
      'task-b': '2026-12-05T10:00:00Z', /* UTC stamp: refused */
      'task-c': '5 December',
      '': '2026-12-05',
      'task-d': 20261205,
    },
  });
  assert.deepEqual(clean.lastSent, { 'task-a': '2026-12-05' });
  assert.equal(clean.enabled, true);
});

test('prefs are stored under one key, normalized on the way in', () => {
  const storage = mem();
  const written = setNotifPrefs({ enabled: true, lastSent: { t1: '2026-12-05' } }, storage);
  assert.deepEqual(written, { enabled: true, lastSent: { t1: '2026-12-05' } });
  assert.equal(JSON.parse(storage.getItem(NOTIF_KEY)).enabled, true);
  assert.deepEqual(getNotifPrefs(storage), written);
  /* A truncated value never throws. */
  storage.setItem(NOTIF_KEY, '{not json');
  assert.deepEqual(getNotifPrefs(storage), { enabled: false, lastSent: {} });
  /* The default is off: no storage at all is not an opt-in. */
  assert.equal(getNotifPrefs(mem()).enabled, false);
});

test('the module and the model agree on the shape of the block', () => {
  assert.equal(notifShape, normalizeNotifPrefs, 'one normalizer, imported, never copied');
});

/* ---------------------------------------------------------------- */
/* wording                                                           */
/* ---------------------------------------------------------------- */

test('the body names the pigs and states a fact, never an alarm', () => {
  setLocale('en');
  assert.equal(joinNames(['Pico']), 'Pico');
  assert.equal(joinNames(['Pico', 'Morticia']), 'Pico and Morticia');
  assert.equal(joinNames(['Pico', 'Miso', 'Morticia']), 'Pico, Miso and Morticia');
  assert.equal(joinNames([]), '');
  assert.equal(joinNames([' Pico ', '']), 'Pico');

  assert.equal(reminderBody({ names: ['Pico'], state: 'overdue', delta: -3 }), 'Pico · 3 days late');
  assert.equal(reminderBody({ names: ['Pico'], state: 'overdue', delta: -1 }), 'Pico · 1 day late');
  assert.equal(reminderBody({ names: ['Pico'], state: 'today', delta: 0 }), 'Pico · due today');
  assert.equal(reminderBody({ names: [], state: 'today' }), 'The household · due today');
  assert.equal(reminderBody({ names: [], state: 'overdue', delta: -2 }), 'The household · 2 days late');
  /* No diagnostic, no instruction, no exclamation mark, no emoji. */
  for (const text of [
    reminderBody({ names: ['Pico'], state: 'overdue', delta: -9 }),
    reminderBody({ names: ['Pico'], state: 'today' }),
  ]) {
    assert.doesNotMatch(text, /[!⚠]/, text);
    assert.doesNotMatch(text, /vet|véto|urgent|appelez|call/i, text);
  }
});

test('a shared task names only the pigs still due, a single one names its pig', () => {
  setLocale('en');
  const [shared] = careReminders([group()]);
  assert.equal(shared.title, 'Vitamin C');
  assert.equal(shared.body, 'Pico · 3 days late');
  assert.equal(shared.tag, 'wheekly-care-task-vit');

  const single = group({
    task: { id: 'task-nail', name: 'Nail trim', scope: 'pigs', pigIds: ['pig-2'] },
    rows: [{ pigId: 'pig-2', pigName: 'Morticia', state: 'today', delta: 0 }],
    shared: false, state: 'today', delta: 0, due: [], dueNames: [],
  });
  const [one] = careReminders([single]);
  assert.equal(one.body, 'Morticia · due today');
});

test('the title follows the active language, a renamed task stays as typed', () => {
  const custom = group({ task: { id: 'task-own', name: 'Fresh hay', scope: 'pigs' } });
  setLocale('fr');
  const [fr] = careReminders([custom]);
  assert.equal(fr.title, 'Fresh hay', 'user text is never translated');
  assert.match(fr.body, /Pico · 3 jours de retard/);
  setLocale('en');
  const [en] = careReminders([custom]);
  assert.equal(en.body, 'Pico · 3 days late');
  const [defaultTask] = careReminders([group()]);
  assert.equal(defaultTask.title, 'Vitamin C');
  setLocale('fr');
  assert.equal(careReminders([group()])[0].title, 'Vitamine C', 'a default name follows the UI language');
  setLocale('en');
});

test('only care due now, and never an archived task', () => {
  setLocale('en');
  const upcoming = group({ state: 'upcoming', delta: 4, due: [], dueNames: [] });
  const paused = group({ task: { id: 'task-p', name: 'Paused', paused: true }, state: 'paused' });
  const archived = group({ task: { id: 'task-a', name: 'Archived', archivedAt: '2026-01-01' } });
  const reminders = careReminders([group(), upcoming, paused, archived]);
  assert.deepEqual(reminders.map((r) => r.taskId), ['task-vit']);
});

test('both languages define every reminder key, with the same anatomy', () => {
  for (const key of Object.keys(DICT.fr).filter((k) => k.startsWith('notif.'))) {
    assert.ok(DICT.en[key] != null, `missing en:${key}`);
  }
  for (const key of Object.keys(DICT.en).filter((k) => k.startsWith('notif.'))) {
    assert.ok(DICT.fr[key] != null, `missing fr:${key}`);
  }
  assert.match(DICT.fr['notif.foot'], /conseil médical/);
  assert.match(DICT.en['notif.foot'], /no medical advice/);
  /* The English UI says pig, never Chon. */
  assert.doesNotMatch(JSON.stringify(DICT.en['notif.body_late']), /Chon/);
  assert.equal(t('notif.body_today', { names: 'Pico' }), 'Pico · due today');
});

/* ---------------------------------------------------------------- */
/* the one-per-day rule                                             */
/* ---------------------------------------------------------------- */

test('a task already sent today is not sent again, another task still is', () => {
  const today = '2026-12-05';
  const reminders = [
    { taskId: 'task-vit', title: 'A', body: 'a' },
    { taskId: 'task-nail', title: 'B', body: 'b' },
  ];
  const prefs = { enabled: true, lastSent: { 'task-vit': today, 'task-nail': '2026-12-04' } };
  const due = pendingReminders(reminders, prefs, today);
  assert.deepEqual(due.map((r) => r.taskId), ['task-nail'], 'yesterday does not block today');
  assert.equal(due[0].date, today);
});

test('toggle off means zero notification, whatever is due', () => {
  const reminders = [{ taskId: 'task-vit', title: 'A', body: 'a' }];
  assert.deepEqual(pendingReminders(reminders, { enabled: false, lastSent: {} }, '2026-12-05'), []);
  assert.deepEqual(pendingReminders(reminders, { enabled: false, lastSent: { 'task-vit': '2026-12-01' } }, '2026-12-05'), []);
});

test('marking a send stamps today, prunes the rest, keeps the toggle', () => {
  const next = markSent(
    { enabled: true, lastSent: { 'task-old': '2026-11-30' } },
    [{ taskId: 'task-vit' }, { taskId: 'task-nail' }],
    '2026-12-05',
  );
  assert.deepEqual(next, {
    enabled: true,
    lastSent: { 'task-vit': '2026-12-05', 'task-nail': '2026-12-05' },
  });
  assert.equal(markSent({ enabled: false, lastSent: {} }, [{ taskId: 'x' }], '2026-12-05').enabled, false);
});

test('the local day is the phone day, not the UTC one', () => {
  /* 00:30 in Paris on the 6th is still the 5th in UTC: the stamp must not slip. */
  const late = new Date(2026, 11, 6, 0, 30);
  assert.equal(localDay(late), '2026-12-06');
  assert.equal(localDay(new Date(2026, 0, 1, 23, 59)), '2026-01-01');
});

/* ---------------------------------------------------------------- */
/* the whole sweep                                                   */
/* ---------------------------------------------------------------- */

test('the sweep shows each due task once, then stays quiet', async () => {
  setLocale('en');
  const storage = mem({ enabled: true, lastSent: {} });
  const shown = [];
  const display = async (reminder) => { shown.push(reminder); return true; };

  const first = await runCareReminders([group()], {
    storage, display, support: { state: 'ok' }, today: '2026-12-05',
  });
  assert.deepEqual(first.shown, ['task-vit']);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].body, 'Pico · 3 days late');
  assert.deepEqual(JSON.parse(storage.getItem(NOTIF_KEY)).lastSent, { 'task-vit': '2026-12-05' });

  const second = await runCareReminders([group()], {
    storage, display, support: { state: 'ok' }, today: '2026-12-05',
  });
  assert.deepEqual(second.shown, [], 'same day, same task: silence');
  assert.equal(shown.length, 1);

  /* Next day it may speak again. */
  const tomorrow = await runCareReminders([group()], {
    storage, display, support: { state: 'ok' }, today: '2026-12-06',
  });
  assert.deepEqual(tomorrow.shown, ['task-vit']);
});

test('with the toggle off the sweep shows nothing and writes nothing', async () => {
  const storage = mem({ enabled: false, lastSent: {} });
  let called = 0;
  const out = await runCareReminders([group()], {
    storage, display: async () => { called += 1; return true; }, support: { state: 'ok' }, today: '2026-12-05',
  });
  assert.deepEqual(out.shown, []);
  assert.equal(called, 0);
  assert.deepEqual(getNotifPrefs(storage), { enabled: false, lastSent: {} });
});

test('a platform that cannot notify is silent, and nothing is stamped', async () => {
  for (const state of ['ios-install', 'unsupported']) {
    const storage = mem({ enabled: true, lastSent: {} });
    let called = 0;
    const out = await runCareReminders([group()], {
      storage, display: async () => { called += 1; return true; }, support: { state }, today: '2026-12-05',
    });
    assert.deepEqual(out.shown, []);
    assert.equal(called, 0);
    assert.deepEqual(getNotifPrefs(storage).lastSent, {}, 'a refusal never counts as sent');
  }
});

test('a refused notification is not stamped, so it can ring later', async () => {
  const storage = mem({ enabled: true, lastSent: {} });
  const out = await runCareReminders([group()], {
    storage, display: async () => false, support: { state: 'ok' }, today: '2026-12-05',
  });
  assert.deepEqual(out.shown, []);
  assert.deepEqual(getNotifPrefs(storage).lastSent, {});
});

/* ---------------------------------------------------------------- */
/* feature detection and the switch                                  */
/* ---------------------------------------------------------------- */

test('iOS in a browser tab is an explanation, not an error', () => {
  assert.deepEqual(notifSupport({ hasNotificationApi: false, hasServiceWorker: false, isStandalone: false, isIOS: true }),
    { state: 'ios-install' });
  assert.deepEqual(notifSupport({ hasNotificationApi: true, hasServiceWorker: false, isStandalone: true, isIOS: true }),
    { state: 'ok' }, 'installed on iOS, web notifications exist');
  assert.deepEqual(notifSupport({ hasNotificationApi: true, hasServiceWorker: false, isStandalone: false, isIOS: false }),
    { state: 'ok' });
  assert.deepEqual(notifSupport({ hasNotificationApi: false, hasServiceWorker: true, isStandalone: false, isIOS: false }),
    { state: 'ok' }, 'a service worker alone can show one');
  assert.deepEqual(notifSupport({ hasNotificationApi: false, hasServiceWorker: false, isStandalone: false, isIOS: false }),
    { state: 'unsupported' });
});

test('enabling asks the permission once and persists only a real grant', async () => {
  const storage = mem();
  const asks = [];
  const granting = { Notification: { permission: 'default', requestPermission: async () => { asks.push(1); return 'granted'; } } };
  const on = await enableNotifs({ storage, support: { state: 'ok' }, ...granting });
  assert.deepEqual(on.outcome, 'granted');
  assert.equal(on.enabled, true);
  assert.equal(asks.length, 1);
  assert.equal(getNotifPrefs(storage).enabled, true);

  const off = mem();
  const refusing = { Notification: { permission: 'default', requestPermission: async () => 'denied' } };
  const denied = await enableNotifs({ storage: off, support: { state: 'ok' }, ...refusing });
  assert.equal(denied.enabled, false);
  assert.equal(denied.outcome, 'denied');
  assert.equal(getNotifPrefs(off).enabled, false, 'a refusal never leaves the toggle on');
});

test('a platform that cannot notify refuses the switch without asking', async () => {
  const storage = mem();
  let asked = false;
  const out = await enableNotifs({
    storage, support: { state: 'ios-install' },
    Notification: { permission: 'default', requestPermission: async () => { asked = true; return 'granted'; } },
  });
  assert.equal(out.enabled, false);
  assert.equal(out.outcome, 'ios-install');
  assert.equal(asked, false, 'no permission prompt the platform cannot honour');
});

test('turning them off keeps the day stamps, so turning them on is not a flood', () => {
  const storage = mem({ enabled: true, lastSent: { t1: '2026-12-05' } });
  const off = disableNotifs(storage);
  assert.equal(off.enabled, false);
  assert.deepEqual(off.lastSent, { t1: '2026-12-05' });
  assert.equal(getNotifPrefs(storage).lastSent.t1, '2026-12-05');
});

test('a display that throws is caught: the log is never broken by a reminder', async () => {
  const storage = mem({ enabled: true, lastSent: {} });
  const out = await runCareReminders([group()], {
    storage,
    display: async () => { throw new Error('boom'); },
    support: { state: 'ok' },
    today: '2026-12-05',
  }).catch(() => 'threw');
  assert.notEqual(out, 'threw', 'runCareReminders does not propagate a display crash');
});

test('showReminder prefers the service worker, falls back to the constructor', async () => {
  const seen = [];
  const registration = { showNotification: async (title, options) => { seen.push({ path: 'sw', title, options }); } };
  assert.equal(await showReminder({ title: 'T', body: 'B', tag: 'x' }, { registration }), true);
  assert.equal(seen[0].path, 'sw');
  assert.equal(seen[0].options.tag, 'x');

  class Fake {
    constructor(title, options) { seen.push({ path: 'ctor', title, options }); }
  }
  Fake.permission = 'granted';
  assert.equal(await showReminder({ title: 'T', body: 'B', tag: 'x' }, { Notification: Fake }), true);
  assert.equal(seen[1].path, 'ctor');

  class Denied { constructor() { throw new Error('nope'); } }
  Denied.permission = 'denied';
  assert.equal(await showReminder({ title: 'T', body: 'B', tag: 'x' }, { Notification: Denied }), false);
  assert.equal(await showReminder({ title: 'T', body: 'B', tag: 'x' }, { Notification: class { constructor() { throw new Error('x'); } } }), false);
});

/* ---------------------------------------------------------------- */
/* backup                                                            */
/* ---------------------------------------------------------------- */

test('the reminders block round-trips a backup, and an old one gains nothing', () => {
  const prefs = { enabled: true, lastSent: { 'task-vit': '2026-12-05' } };
  const clean = normalizeBackupSettings(JSON.parse(JSON.stringify({ notif: prefs })));
  assert.deepEqual(clean.notif, prefs);

  const old = normalizeBackupSettings({ theme: 'cream', lang: 'fr' });
  assert.equal(old.notif, undefined, 'a backup written before reminders has no block');

  /* Damaged input never turns a reminder on by itself. */
  const junk = normalizeBackupSettings({ notif: { enabled: 'yes', lastSent: ['2026-12-05'] } });
  assert.deepEqual(junk.notif, { enabled: false, lastSent: {} });
  assert.equal(normalizeBackupSettings({ notif: 'on' }), null);
  assert.equal(normalizeBackupSettings({ notif: ['x'] }), null);
});

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the toggle row is a real Settings toggle, off by default, token-styled', () => {
  const settings = text('../js/views/settings.js');
  assert.match(settings, /data-notif-toggle/, 'the row carries its own hook');
  assert.match(settings, /type="checkbox" id="notif-toggle"/);
  /* The switch is disabled where the platform cannot notify: the iOS tab and
     an unsupported browser both land on the same disabled row. */
  assert.match(settings, /\$\{usable \? '' : 'disabled'\}/);
  assert.match(settings, /notif\.ios/);
  assert.match(settings, /notif\.unsupported/);

  const css = text('../app.css');
  const block = (css.match(/\.notif-row\{([^}]*)\}/) || [])[1] || '';
  assert.match(block, /min-height:56px/, 'a 56 px line, above the 48 px floor');
  assert.match(css, /\.notif-row:has\(input:disabled\)/, 'a disabled row reads as dimmed, not broken');
});

test('the service worker answers a tapped reminder', () => {
  const sw = text('../sw.js');
  assert.match(sw, /addEventListener\('notificationclick'/, 'a tap does something');
  assert.match(sw, /includeUncontrolled: true/, 'an installed app with no controller still opens');
  assert.match(sw, /#\/care/, 'it lands on the care list');
  assert.match(sw, /notification\.close\(\)/, 'the notification is dismissed');
});

test('restoring the block writes the same local key the toggle reads', async () => {
  const { readSettings } = await import('../js/backup.js');
  const storage = globalThis.localStorage;
  storage.clear();
  setNotifPrefs({ enabled: true, lastSent: { t1: '2026-12-05' } }, storage);
  const settings = readSettings();
  assert.deepEqual(settings.notif, { enabled: true, lastSent: { t1: '2026-12-05' } }, 'the export carries it');
  storage.clear();
  assert.equal(getNotifPrefs(storage).enabled, false);
});
