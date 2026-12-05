/* Unit tests for app/js/model.js — run with `node --test app/tests/` */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addMonths, addFrequency, daysBetween, everyFromDays, taskV1ToV2, migrateV1Snapshot,
  computeCareRows, careLabel, weightDropAlert, weightGuard, weightSummary, everyLabel, todoCount,
  groupCareRows, aggregateCareState, nextCareGroup, everyDays, attentionGroups,
} from '../js/model.js';

/* ------------------------------------------------------------------ */
/* dates                                                               */
/* ------------------------------------------------------------------ */

/* English is the app default now; these assertions read the French labels. */
import { setLocale } from '../js/i18n/index.js';
setLocale('fr');
test('addDays crosses months and years', () => {
  assert.equal(addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-28', 8), '2026-04-05');
});

test('addMonths clamps to the end of the month', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2026-03-31', 1), '2026-04-30');
  assert.equal(addMonths('2026-05-15', 12), '2027-05-15');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
});

test('addFrequency handles days, weeks and calendar months', () => {
  assert.equal(addFrequency('2026-11-30', { n: 1, unit: 'day' }), '2026-12-01');
  assert.equal(addFrequency('2026-11-30', { n: 4, unit: 'week' }), '2026-12-28');
  assert.equal(addFrequency('2026-01-31', { n: 1, unit: 'month' }), '2026-02-28');
  assert.equal(addFrequency('2026-11-30', { n: 3, unit: 'month' }), '2027-02-28');
});

test('daysBetween is exact across DST changes', () => {
  // Europe/Paris springs forward on 2026-03-29 and falls back on 2026-10-25.
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(daysBetween('2026-10-24', '2026-10-26'), 2);
  assert.equal(daysBetween('2026-11-30', '2026-11-23'), -7);
  assert.equal(daysBetween('2026-11-30', '2026-11-30'), 0);
});

/* ------------------------------------------------------------------ */
/* care schedule                                                       */
/* ------------------------------------------------------------------ */
const pig = (id, createdAt = '2026-01-01T09:00:00.000Z') => ({ id, name: id, createdAt });
const task = (over = {}) => ({
  id: 'task-1', name: 'Vitamin C', icon: 'pill',
  every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: ['p1'],
  startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true,
  createdAt: '2026-11-01T08:00:00.000Z', ...over,
});

test('no log: due = startDate + frequency, never "due today" by default', () => {
  const rows = computeCareRows({
    tasks: [task({ every: { n: 4, unit: 'week' }, startDate: '2026-11-01' })],
    pigs: [pig('p1')], logs: [], today: '2026-11-02',
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].due, '2026-11-29');
  assert.equal(rows[0].state, 'upcoming');
  assert.equal(rows[0].delta, 27);
});

test('a pig added later is anchored on its own creation date', () => {
  const rows = computeCareRows({
    tasks: [task({ every: { n: 1, unit: 'week' }, pigIds: ['p1', 'p2'] })],
    pigs: [pig('p1', '2026-01-01T09:00:00.000Z'), pig('p2', '2026-11-29T10:00:00.000Z')],
    logs: [], today: '2026-11-30',
  });
  const p2 = rows.find((r) => r.pigId === 'p2');
  assert.equal(p2.due, '2026-12-06');
  assert.equal(p2.state, 'upcoming');
});

test('last log + frequency drives the next due date', () => {
  const rows = computeCareRows({
    tasks: [task({ every: { n: 2, unit: 'week' } })],
    pigs: [pig('p1')],
    logs: [
      { id: 'l1', taskId: 'task-1', pigId: 'p1', date: '2026-11-10' },
      { id: 'l2', taskId: 'task-1', pigId: 'p1', date: '2026-11-20' },
    ],
    today: '2026-11-30',
  });
  assert.equal(rows[0].last.date, '2026-11-20');
  assert.equal(rows[0].due, '2026-12-04');
  assert.equal(rows[0].state, 'upcoming');
});

test('overdue / today / upcoming states', () => {
  const logs = (date) => [{ id: 'l', taskId: 'task-1', pigId: 'p1', date }];
  const state = (date, today) => computeCareRows({
    tasks: [task()], pigs: [pig('p1')], logs: logs(date), today,
  })[0].state;
  assert.equal(state('2026-11-20', '2026-11-30'), 'overdue');
  assert.equal(state('2026-11-29', '2026-11-30'), 'today');
  assert.equal(state('2026-11-30', '2026-11-30'), 'upcoming');
});

test('paused tasks are parked, archived tasks disappear', () => {
  const base = { pigs: [pig('p1')], logs: [], today: '2026-11-30' };
  const paused = computeCareRows({ ...base, tasks: [task({ paused: true })] });
  assert.equal(paused.length, 1);
  assert.equal(paused[0].state, 'paused');
  assert.equal(careLabel(paused[0], 'en'), 'Paused');
  assert.equal(careLabel(paused[0]), 'En pause', 'the active language here is French');

  const archived = computeCareRows({ ...base, tasks: [task({ archivedAt: '2026-11-20T10:00:00Z' })] });
  assert.equal(archived.length, 0);
});

test('scope: household is one row, pigs scope follows pigIds', () => {
  const rows = computeCareRows({
    tasks: [
      task({ id: 'h', scope: 'household', pigIds: [] }),
      task({ id: 'p', scope: 'pigs', pigIds: ['p2'] }),
    ],
    pigs: [pig('p1'), pig('p2')], logs: [], today: '2026-11-30',
  });
  assert.equal(rows.filter((r) => r.task.id === 'h').length, 1);
  assert.equal(rows.filter((r) => r.task.id === 'h')[0].pigId, null);
  assert.deepEqual(rows.filter((r) => r.task.id === 'p').map((r) => r.pigId), ['p2']);
});

test('one row per (task, pig) — no duplicates between careRows and tasksForPig', () => {
  const rows = computeCareRows({
    tasks: [task({ pigIds: ['p1', 'p2'] })],
    pigs: [pig('p1'), pig('p2'), pig('p3')], logs: [], today: '2026-11-30',
  });
  assert.equal(rows.length, 2);
  assert.deepEqual([...new Set(rows.map((r) => `${r.task.id}|${r.pigId}`))].length, 2);
});

test('careLabel wording', () => {
  assert.equal(careLabel({ state: 'overdue', delta: -3 }, 'en'), '3 days late');
  assert.equal(careLabel({ state: 'overdue', delta: -12 }, 'en'), '12 days late');
  assert.equal(careLabel({ state: 'overdue', delta: -1 }, 'en'), '1 day late');
  assert.equal(careLabel({ state: 'today', delta: 0 }, 'en'), 'Due today');
  assert.equal(careLabel({ state: 'upcoming', delta: 1 }, 'en'), 'Due tomorrow');
  assert.equal(careLabel({ state: 'upcoming', delta: 5 }, 'en'), 'Due in 5 days');
  /* French — the default: 0 and 1 take the singular form. */
  assert.equal(careLabel({ state: 'overdue', delta: 0 }), '0 jour de retard');
  assert.equal(careLabel({ state: 'overdue', delta: -1 }), '1 jour de retard');
  assert.equal(careLabel({ state: 'overdue', delta: -3 }), '3 jours de retard');
  assert.equal(careLabel({ state: 'today', delta: 0 }), 'À faire aujourd’hui');
  assert.equal(careLabel({ state: 'upcoming', delta: 1 }), 'Demain');
});

/* ------------------------------------------------------------------ */
/* weight alert                                                        */
/* ------------------------------------------------------------------ */
const pt = (at, grams) => ({ id: at + grams, at, grams });

test('no alert from a single weigh-in', () => {
  assert.equal(weightDropAlert([pt('2026-11-30', 500)]), null);
  assert.equal(weightDropAlert([]), null);
});

test('two weigh-ins on the same day never alert', () => {
  assert.equal(weightDropAlert([pt('2026-11-30', 600), pt('2026-11-30', 500)]), null);
});

test('alert window is 7 to 14 days', () => {
  // 6 days: too short to be a trend
  assert.equal(weightDropAlert([pt('2026-11-24', 600), pt('2026-11-30', 500)]), null);
  // 7 days: fires
  assert.ok(weightDropAlert([pt('2026-11-23', 600), pt('2026-11-30', 500)]));
  // 14 days: fires
  assert.ok(weightDropAlert([pt('2026-11-16', 600), pt('2026-11-30', 500)]));
  // 15 days: out of the window
  assert.equal(weightDropAlert([pt('2026-11-15', 600), pt('2026-11-30', 500)]), null);
});

test('alert needs 85 g OR 7 % of the reference weight', () => {
  // 80 g on 1.5 kg = 5.3 % → no
  assert.equal(weightDropAlert([pt('2026-11-23', 1500), pt('2026-11-30', 1420)]), null);
  // 84 g on 1.4 kg = 6 % → no, but 85 g would pass the gram rule
  assert.equal(weightDropAlert([pt('2026-11-23', 1400), pt('2026-11-30', 1316)]), null);
  assert.ok(weightDropAlert([pt('2026-11-23', 1400), pt('2026-11-30', 1315)]));
  // 60 g on 450 g = 13 % → yes (small pig, percentage rule)
  assert.ok(weightDropAlert([pt('2026-11-23', 450), pt('2026-11-30', 390)]));
  // 40 g on 450 g = 8.9 % → yes
  assert.ok(weightDropAlert([pt('2026-11-23', 450), pt('2026-11-30', 410)]));
  // 20 g on 450 g = 4.4 % → no
  assert.equal(weightDropAlert([pt('2026-11-23', 450), pt('2026-11-30', 430)]), null);
});

test('a gain never alerts, and the reference is the most recent one in the window', () => {
  assert.equal(weightDropAlert([pt('2026-11-20', 500), pt('2026-11-30', 560)]), null);
  const alert = weightDropAlert([
    pt('2026-11-16', 900), pt('2026-11-23', 700), pt('2026-11-30', 600),
  ]);
  assert.equal(alert.from.at, '2026-11-23');
  assert.equal(alert.days, 7);
  assert.equal(alert.delta, 100);
});

test('weight guard flags a jump above 10 % of the last weigh-in', () => {
  const pts = [pt('2026-11-23', 500)];
  assert.equal(weightGuard(pts, 545), null);
  assert.ok(weightGuard(pts, 551));
  assert.ok(weightGuard(pts, 440));
  assert.equal(weightGuard([], 500), null);
  const guard = weightGuard(pts, 600);
  assert.equal(Math.round(guard.pct), 20);
});

test('weightSummary is the delta against the previous point', () => {
  assert.deepEqual(weightSummary([]), { latest: null, delta: null });
  const sum = weightSummary([pt('2026-11-23', 500), pt('2026-11-30', 520)]);
  assert.equal(sum.delta, 20);
});

/* ------------------------------------------------------------------ */
/* migration v1 → v2                                                   */
/* ------------------------------------------------------------------ */
test('everyFromDays picks the natural unit', () => {
  assert.deepEqual(everyFromDays(1), { n: 1, unit: 'day' });
  assert.deepEqual(everyFromDays(2), { n: 2, unit: 'day' });
  assert.deepEqual(everyFromDays(7), { n: 1, unit: 'week' });
  assert.deepEqual(everyFromDays(14), { n: 2, unit: 'week' });
  assert.deepEqual(everyFromDays(28), { n: 4, unit: 'week' });
  assert.deepEqual(everyFromDays(30), { n: 1, unit: 'month' });
  assert.deepEqual(everyFromDays(90), { n: 3, unit: 'month' });
  assert.equal(everyLabel(everyFromDays(28), 'en'), 'every 4 weeks');
  assert.equal(everyLabel(everyFromDays(1), 'en'), 'every day');
  assert.equal(everyLabel(everyFromDays(28)), 'toutes les 4 semaines');
  assert.equal(everyLabel(everyFromDays(1)), 'chaque jour');
});

test('v1 "pig" tasks become "pigs" tasks with every existing pig', () => {
  const pigs = [{ id: 'p1', name: 'Choupi' }, { id: 'p2', name: 'Pico' }];
  const v1 = { id: 't1', name: 'Nail trim', everyDays: 28, scope: 'pig', icon: 'scissors', isDefault: true, createdAt: '2026-11-20T10:00:00.000Z' };
  const v2 = taskV1ToV2(v1, pigs, []);
  assert.equal(v2.scope, 'pigs');
  assert.deepEqual(v2.pigIds, ['p1', 'p2']);
  assert.deepEqual(v2.every, { n: 4, unit: 'week' });
  assert.equal(v2.startDate, '2026-11-20');
  assert.equal(v2.paused, false);
  assert.equal(v2.archivedAt, null);
  assert.equal(v2.isDefault, true);
  assert.equal(v2.everyDays, undefined);
});

test('v1 startDate comes from the oldest log of that task', () => {
  const v1 = { id: 't1', name: 'Vitamin C', everyDays: 1, scope: 'pig', createdAt: '2026-01-01T10:00:00.000Z' };
  const logs = [
    { id: 'l1', taskId: 't1', pigId: 'p1', date: '2026-06-10' },
    { id: 'l2', taskId: 't1', pigId: 'p2', date: '2026-03-02' },
    { id: 'l3', taskId: 'other', pigId: 'p1', date: '2025-12-01' },
  ];
  assert.equal(taskV1ToV2(v1, [{ id: 'p1' }], logs).startDate, '2026-03-02');
});

test('household tasks keep an empty pigIds array', () => {
  const v2 = taskV1ToV2({ id: 'h', name: 'Cage clean', everyDays: 7, scope: 'household', createdAt: '2026-11-01T00:00:00Z' }, [{ id: 'p1' }], []);
  assert.equal(v2.scope, 'household');
  assert.deepEqual(v2.pigIds, []);
  assert.deepEqual(v2.every, { n: 1, unit: 'week' });
  assert.equal(Array.isArray(v2.pigIds), true);
});

test('migrateV1Snapshot upgrades tasks, symptoms and photos without losing data', () => {
  const snapshot = {
    pigs: [{ id: 'p1', name: 'Choupi' }],
    tasks: [{ id: 't1', name: 'Vitamin C', everyDays: 1, scope: 'pig', isDefault: true, createdAt: '2026-11-01T09:00:00.000Z' }],
    logs: [{ id: 'l1', taskId: 't1', pigId: 'p1', date: '2026-11-10' }],
    weights: [{ id: 'w1', pigId: 'p1', grams: 500, at: '2026-11-29' }],
    visits: [{ id: 'v1', pigId: 'p1', date: '2026-11-20', cost: 40 }],
    symptoms: [{ id: 's1', pigId: 'p1', title: 'Crusty nose', date: '2026-11-10', createdAt: '2026-11-10T09:00:00Z' }],
    photos: [
      { id: 'ph1', symptomId: 's1', takenAt: '2026-11-10', blob: 'blob-A' },
      { id: 'ph2', symptomId: 's1', takenAt: '2026-11-12', blob: 'blob-B' },
    ],
  };
  const v2 = migrateV1Snapshot(snapshot);
  assert.equal(v2.pigs.length, 1);
  assert.equal(v2.weights.length, 1);
  assert.equal(v2.visits.length, 1);
  assert.equal(v2.logs.length, 1);
  assert.deepEqual(v2.tasks[0].pigIds, ['p1']);
  assert.equal(v2.tasks[0].startDate, '2026-11-10');
  assert.equal(v2.symptoms[0].status, 'open');
  assert.equal(v2.symptoms[0].startDate, '2026-11-10');
  assert.equal(v2.symptoms[0].title, 'Crusty nose');
  assert.equal(v2.photos.length, 2);
  assert.equal(v2.photos[0].note, '');
  assert.equal(v2.photos[1].takenAt, '2026-11-12');
  // the input snapshot is left untouched
  assert.equal(snapshot.tasks[0].everyDays, 1);
  assert.equal(snapshot.tasks[0].pigIds, undefined);
});

test('migrateV1Snapshot does not invent pigs or tasks', () => {
  const v2 = migrateV1Snapshot({});
  assert.deepEqual(v2.pigs, []);
  assert.deepEqual(v2.tasks, []);
  assert.deepEqual(v2.photos, []);
});

/* ------------------------------------------------------------------ */
/* todoCount — the single "to do now" definition                        */
/* ------------------------------------------------------------------ */
test('todoCount counts overdue and due-today rows only', () => {
  const pigs = [
    { id: 'p1', name: 'A', createdAt: '2026-11-01' },
    { id: 'p2', name: 'B', createdAt: '2026-11-01' },
  ];
  const tasks = [
    { id: 't1', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2'], every: { n: 1, unit: 'day' }, startDate: '2026-11-29', paused: false, archivedAt: null },
  ];
  const rows = computeCareRows({ tasks, pigs, logs: [], today: '2026-11-30' });
  // Both pigs are due today (anchor = start date, due = start + 1 day).
  assert.equal(todoCount(rows), 2);
});

test('todoCount ignores paused, archived and upcoming rows', () => {
  const base = { scope: 'pigs', pigIds: ['p1'], every: { n: 1, unit: 'day' }, startDate: '2026-11-25' };
  const pigs = [{ id: 'p1', name: 'A', createdAt: '2026-11-01' }];
  const tasks = [
    { ...base, id: 'due', name: 'Due today', paused: false, archivedAt: null },
    { ...base, id: 'paused', name: 'Paused', paused: true, archivedAt: null },
    { ...base, id: 'archived', name: 'Archived', paused: false, archivedAt: '2026-11-28T10:00:00.000Z' },
    { ...base, id: 'upcoming', name: 'Upcoming', paused: false, archivedAt: null, startDate: '2026-11-30' },
  ];
  const logs = [
    { id: 'l1', taskId: 'due', pigId: 'p1', date: '2026-11-29' },
    { id: 'l2', taskId: 'paused', pigId: 'p1', date: '2026-11-29' },
    { id: 'l3', taskId: 'archived', pigId: 'p1', date: '2026-11-29' },
  ];
  const rows = computeCareRows({ tasks, pigs, logs, today: '2026-11-30', includeArchived: true });
  assert.equal(todoCount(rows), 1, 'only the live, unpaused, due row counts');
});

test('todoCount is empty for no pigs and never counts weigh-ins', () => {
  assert.equal(todoCount([]), 0);
  assert.equal(todoCount(computeCareRows({ tasks: [], pigs: [], logs: [], today: '2026-11-30' })), 0);
});

/* ------------------------------------------------------------------ */
/* groupCareRows — one line per shared per-pig task                    */
/* ------------------------------------------------------------------ */
const PIGS3 = [
  { id: 'p1', name: 'Choupi', createdAt: '2026-10-01' },
  { id: 'p2', name: 'Pico', createdAt: '2026-10-01' },
  { id: 'p3', name: 'Mochi', createdAt: '2026-10-01' },
];
const TODAY = '2026-11-30';

test('one pig means no group: the line stays a plain row', () => {
  const tasks = [{ id: 'solo', name: 'Ear check', scope: 'pigs', pigIds: ['p1'], every: { n: 7, unit: 'day' }, startDate: '2026-11-30', paused: false, archivedAt: null }];
  const rows = computeCareRows({ tasks, pigs: PIGS3, logs: [], today: TODAY });
  const groups = groupCareRows(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].shared, false);
  assert.equal(groups[0].rows.length, 1);
});

test('several pigs on one task fold into one line with the worst state', () => {
  const tasks = [{ id: 'vit', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2', 'p3'], every: { n: 1, unit: 'day' }, startDate: '2026-11-17', paused: false, archivedAt: null }];
  const logs = [
    { id: 'a', taskId: 'vit', pigId: 'p1', date: '2026-11-29' }, // due today
    { id: 'b', taskId: 'vit', pigId: 'p3', date: '2026-11-30' }, // ahead: due tomorrow
  ];
  const groups = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs, today: TODAY }));
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.equal(g.shared, true);
  assert.deepEqual(g.pigNames, ['Choupi', 'Mochi', 'Pico'], 'names read alphabetically');
  assert.equal(g.state, 'overdue', 'the most late pig decides the line');
  assert.equal(g.delta, -12);
  assert.equal(careLabel(g, 'en'), '12 days late');
  assert.deepEqual(g.due.map((r) => r.pigName).sort(), ['Choupi', 'Pico'], 'only due pigs are ticked by Done for all');
});

test('some pigs up to date, some late: the group still reads late', () => {
  const tasks = [{ id: 'nail', name: 'Nail trim', scope: 'pigs', pigIds: ['p1', 'p2'], every: { n: 1, unit: 'week' }, startDate: '2026-11-01', paused: false, archivedAt: null }];
  const logs = [
    { id: 'a', taskId: 'nail', pigId: 'p1', date: '2026-11-30' }, // due in 7 days
  ];
  const [g] = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs, today: TODAY }));
  assert.equal(g.shared, true);
  assert.equal(g.state, 'overdue');
  assert.equal(g.rows.length, 2);
  assert.equal(g.due.length, 1);
});

test('paused and archived per-pig tasks are never folded together', () => {
  const tasks = [
    { id: 'pause', name: 'Paused task', scope: 'pigs', pigIds: ['p1', 'p2'], every: { n: 1, unit: 'day' }, startDate: '2026-11-20', paused: true, archivedAt: null },
    { id: 'arch', name: 'Old task', scope: 'pigs', pigIds: ['p1', 'p2'], every: { n: 1, unit: 'day' }, startDate: '2026-11-20', paused: false, archivedAt: '2026-11-25T10:00:00.000Z' },
  ];
  const rows = computeCareRows({ tasks, pigs: PIGS3, logs: [], today: TODAY, includeArchived: true });
  const groups = groupCareRows(rows);
  assert.equal(groups.filter((g) => g.task.id === 'pause').length, 2);
  assert.equal(groups.filter((g) => g.task.id === 'arch').length, 2);
  assert.ok(groups.every((g) => g.shared === false));
});

test('a mixed scope keeps household lines plain and groups only per-pig tasks', () => {
  const tasks = [
    { id: 'house', name: 'Cage clean', scope: 'household', pigIds: [], every: { n: 1, unit: 'week' }, startDate: '2026-11-20', paused: false, archivedAt: null },
    { id: 'pigs', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2'], every: { n: 1, unit: 'day' }, startDate: '2026-11-20', paused: false, archivedAt: null },
  ];
  const groups = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs: [], today: TODAY }));
  assert.equal(groups.length, 2);
  const house = groups.find((g) => g.task.id === 'house');
  const perPig = groups.find((g) => g.task.id === 'pigs');
  assert.equal(house.shared, false);
  assert.equal(house.rows.length, 1);
  assert.equal(perPig.shared, true);
  assert.equal(perPig.rows.length, 2);
});

test('aggregateCareState prefers overdue, then today, then the nearest upcoming', () => {
  assert.equal(aggregateCareState([{ state: 'upcoming', delta: 4 }, { state: 'today', delta: 0 }]).state, 'today');
  assert.equal(aggregateCareState([{ state: 'upcoming', delta: 4 }, { state: 'upcoming', delta: 2 }]).delta, 2);
  assert.equal(aggregateCareState([{ state: 'overdue', delta: -2 }, { state: 'overdue', delta: -9 }]).delta, -9);
  assert.equal(aggregateCareState([]).state, 'upcoming');
});

/* ------------------------------------------------------------------ */
/* ticking a shared task, one pig at a time                            */
/* ------------------------------------------------------------------ */

/** Simulate a check-in: append a log, recompute, regroup (what the app does). */
function tick({ tasks, logs, pigId, date = TODAY }) {
  const next = [...logs, { id: 'l' + logs.length + ':' + pigId, taskId: tasks[0].id, pigId, date }];
  const groups = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs: next, today: TODAY }), TODAY);
  return { tasks, logs: next, groups };
}

const vitaminForThree = () => [{
  id: 'vit', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2', 'p3'],
  every: { n: 1, unit: 'day' }, startDate: TODAY, firstDue: TODAY,
  paused: false, archivedAt: null,
}];

test('a shared daily task shrinks pig by pig until the line is gone', () => {
  const tasks = vitaminForThree();
  let state = { tasks, logs: [] };
  let groups = groupCareRows(computeCareRows({ ...state, pigs: PIGS3, today: TODAY }), TODAY);
  assert.equal(groups[0].state, 'today');
  assert.deepEqual(groups[0].dueNames, ['Choupi', 'Mochi', 'Pico'], 'all three wait at first');
  assert.deepEqual(groups[0].doneToday, []);

  /* First pig: the line still exists, but only for the two left. */
  state = tick({ ...state, pigId: 'p1' });
  groups = state.groups;
  assert.equal(groups[0].state, 'today', 'the two remaining pigs keep the line due');
  assert.deepEqual(groups[0].dueNames, ['Mochi', 'Pico'], 'the ticked pig is not proposed again');
  assert.deepEqual(groups[0].doneToday.map((r) => r.pigName), ['Choupi']);
  assert.equal(groups[0].due.length, 2, '"Done for all" only covers what is left');

  /* Second pig. */
  state = tick({ ...state, pigId: 'p2' });
  groups = state.groups;
  assert.deepEqual(groups[0].dueNames, ['Mochi']);
  assert.deepEqual(groups[0].doneToday.map((r) => r.pigName), ['Choupi', 'Pico']);

  /* Last pig: the line leaves the to-do lists on its own. */
  state = tick({ ...state, pigId: 'p3' });
  groups = state.groups;
  assert.deepEqual(groups[0].due, []);
  assert.equal(attentionGroups(groups).length, 0, 'nothing left to do');
  assert.equal(nextCareGroup(groups), null, 'the hero moves on');
  assert.equal(groups[0].state, 'upcoming');
});

test('each pig keeps its own check-in and its own next due date', () => {
  const tasks = [{ id: 'vit', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2', 'p3'], every: { n: 3, unit: 'day' }, startDate: '2026-11-01', paused: false, archivedAt: null }];
  const logs = [
    { id: 'a', taskId: 'vit', pigId: 'p1', date: '2026-11-27' },
    { id: 'b', taskId: 'vit', pigId: 'p2', date: '2026-11-30' },
    { id: 'c', taskId: 'vit', pigId: 'p3', date: '2026-11-20' },
  ];
  const rows = computeCareRows({ tasks, pigs: PIGS3, logs, today: TODAY });
  const byPig = new Map(rows.map((r) => [r.pigId, r]));
  assert.equal(byPig.get('p1').due, '2026-11-30');
  assert.equal(byPig.get('p2').due, '2026-12-03');
  assert.equal(byPig.get('p3').due, '2026-11-23');
  assert.equal(byPig.get('p3').state, 'overdue');
  const [g] = groupCareRows(rows, TODAY);
  assert.deepEqual(g.dueNames, ['Choupi', 'Mochi'], 'the pig due today and the late one, not the one done today');
});

test('undoing the last check-in puts exactly that pig back on the line', () => {
  const tasks = vitaminForThree();
  let state = tick({ tasks, logs: [], pigId: 'p1' });
  state = tick({ ...state, pigId: 'p2' });
  assert.deepEqual(state.groups[0].dueNames, ['Mochi']);

  /* Undo the last check-in (p2): remove precisely that log, recompute. */
  const undone = state.logs.filter((l) => !(l.taskId === 'vit' && l.pigId === 'p2'));
  const groups = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs: undone, today: TODAY }), TODAY);
  assert.deepEqual(groups[0].dueNames, ['Mochi', 'Pico']);
  assert.deepEqual(groups[0].doneToday.map((r) => r.pigName), ['Choupi']);
});

test('a household task stays one plain line and leaves once ticked', () => {
  const tasks = [{ id: 'cage', name: 'Cage clean', scope: 'household', pigIds: [], every: { n: 1, unit: 'week' }, startDate: TODAY, firstDue: TODAY, paused: false, archivedAt: null }];
  let rows = computeCareRows({ tasks, pigs: PIGS3, logs: [], today: TODAY });
  let groups = groupCareRows(rows, TODAY);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].shared, false);
  assert.equal(groups[0].rows[0].pigId, null);
  assert.equal(groups[0].state, 'today');

  rows = computeCareRows({ tasks, pigs: PIGS3, logs: [{ id: 'x', taskId: 'cage', pigId: null, date: TODAY }], today: TODAY });
  groups = groupCareRows(rows, TODAY);
  assert.equal(groups[0].state, 'upcoming');
  assert.equal(attentionGroups(groups).length, 0);
  assert.equal(groups[0].rows[0].due, '2026-12-07', 'next due is the tap day plus one week');
});

test('an anchored task keeps its free frequency and is spent pig by pig', () => {
  const tasks = [{
    id: 'vit', name: 'Vitamin C', scope: 'pigs', pigIds: ['p1', 'p2', 'p3'],
    every: { n: 10, unit: 'day' }, startDate: '2026-11-10', firstDue: '2026-11-20',
    paused: false, archivedAt: null,
  }];
  let groups = groupCareRows(computeCareRows({ tasks, pigs: PIGS3, logs: [], today: TODAY }), TODAY);
  assert.ok(groups[0].rows.every((r) => r.anchored && r.state === 'today' && r.delta === 0), 'never late, never amber');

  const state = tick({ tasks, logs: [], pigId: 'p2', date: TODAY });
  const row = state.groups[0].rows.find((r) => r.pigId === 'p2');
  assert.equal(row.anchored, false, 'the first tick spends the anchor for that pig only');
  assert.equal(row.due, '2026-12-10', 'next due = tap day + 10 days, frequency untouched');
  assert.equal(state.groups[0].due.find((r) => r.pigId === 'p1').anchored, true, 'other pigs keep theirs');
  assert.deepEqual(state.groups[0].dueNames, ['Choupi', 'Mochi']);
});

/* ------------------------------------------------------------------ */
/* nextCareGroup — the one thing Today opens on                        */
/* ------------------------------------------------------------------ */
const G = (id, state, delta, every, name = id) => ({
  task: { id, name, every, archivedAt: null, paused: false },
  state, delta, rows: [], pigIds: [], pigNames: [], due: [],
});

test('nextCareGroup returns null when nothing is due', () => {
  assert.equal(nextCareGroup([]), null);
  assert.equal(nextCareGroup([G('a', 'upcoming', 6, { n: 1, unit: 'week' })]), null);
  const paused = G('b', 'paused', -30, { n: 1, unit: 'day' });
  const archived = G('c', 'overdue', -30, { n: 1, unit: 'day' });
  archived.task.archivedAt = '2026-01-01';
  assert.equal(nextCareGroup([paused, archived]), null);
});

test('nextCareGroup picks the oldest overdue group', () => {
  const groups = [
    G('nails', 'overdue', -4, { n: 4, unit: 'week' }),
    G('cage', 'overdue', -9, { n: 1, unit: 'week' }),
    G('vitc', 'today', 0, { n: 1, unit: 'day' }),
  ];
  assert.equal(nextCareGroup(groups).task.id, 'cage');
});

test('nextCareGroup falls back to the most frequent thing due today', () => {
  const groups = [
    G('monthly', 'today', 0, { n: 1, unit: 'month' }),
    G('daily', 'today', 0, { n: 1, unit: 'day' }),
    G('weekly', 'today', 0, { n: 1, unit: 'week' }),
  ];
  assert.equal(nextCareGroup(groups).task.id, 'daily');
  assert.equal(everyDays({ every: { n: 3, unit: 'week' } }), 21);
});

test('nextCareGroup is deterministic on a tie', () => {
  const a = G('b-task', 'overdue', -5, { n: 1, unit: 'week' }, 'B');
  const b = G('a-task', 'overdue', -5, { n: 1, unit: 'week' }, 'A');
  assert.equal(nextCareGroup([a, b]).task.id, 'a-task');
  assert.equal(nextCareGroup([b, a]).task.id, 'a-task');
});
