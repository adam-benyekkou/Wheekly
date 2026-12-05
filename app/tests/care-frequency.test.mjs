/* Wheekly — fréquence libre et première échéance
   The schedule rules added on top of v2: "tous les N jours/semaines/mois" and
   a chosen first due date. The first occurrence of an anchored task is never
   late; every occurrence after the first tick follows the normal rule. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addFrequency, addMonths, daysBetween, computeCareRows, careLabel,
  everyLabel, everyTitle, todoCount, groupCareRows, validateSnapshot,
  isValidFrequencyInput, normalizeEvery, taskEvery,
} from '../js/model.js';
import { t, setLocale } from '../js/i18n/index.js';

const pig = (id, createdAt = '2026-01-01T09:00:00.000Z') => ({ id, name: id, createdAt });
const task = (over = {}) => ({
  id: 'task-1', name: 'Cortisone', icon: 'pill',
  every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: ['p1'],
  startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: false,
  createdAt: '2026-11-01T08:00:00.000Z', ...over,
});

/* ------------------------------------------------------------------ */
/* next due date                                                       */
/* ------------------------------------------------------------------ */

/* The app now defaults to English; these assertions are about the French UI. */
setLocale('fr');
test('fréquence en jours, semaines et mois (fins de mois, année bissextile)', () => {
  assert.equal(addFrequency('2026-11-30', { n: 10, unit: 'day' }), '2026-12-10');
  assert.equal(addFrequency('2026-11-30', { n: 3, unit: 'week' }), '2026-12-21');
  assert.equal(addFrequency('2026-01-31', { n: 1, unit: 'month' }), '2026-02-28');
  assert.equal(addFrequency('2024-01-31', { n: 1, unit: 'month' }), '2024-02-29');
  assert.equal(addFrequency('2024-02-29', { n: 12, unit: 'month' }), '2025-02-28');
  assert.equal(addFrequency('2026-03-31', { n: 1, unit: 'month' }), '2026-04-30');
  assert.equal(addFrequency('2026-12-31', { n: 2, unit: 'month' }), '2027-02-28');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  /* 31 décembre + 1 mois : janvier a 31 jours, la date est conservée. */
  assert.equal(addFrequency('2026-12-31', { n: 1, unit: 'month' }), '2027-01-31');
});

/* ------------------------------------------------------------------ */
/* first due date                                                      */
/* ------------------------------------------------------------------ */
test('première échéance aujourd’hui : due today, aucun retard', () => {
  const [row] = computeCareRows({
    tasks: [task({ firstDue: '2026-11-30', every: { n: 10, unit: 'day' } })],
    pigs: [pig('p1')], logs: [], today: '2026-11-30',
  });
  assert.equal(row.due, '2026-11-30');
  assert.equal(row.state, 'today');
  assert.equal(row.delta, 0, 'aucun jour de retard compté');
  assert.equal(row.anchored, true);
  assert.equal(row.hasLog, false);
  assert.equal(careLabel(row), 'À faire aujourd’hui');
  assert.doesNotMatch(careLabel(row), /retard/);
});

test('première échéance il y a 3 jours : toujours « aujourd’hui », jamais en retard', () => {
  const [row] = computeCareRows({
    tasks: [task({ firstDue: '2026-11-27', every: { n: 10, unit: 'day' } })],
    pigs: [pig('p1')], logs: [], today: '2026-11-30',
  });
  assert.equal(row.state, 'today');
  assert.equal(row.delta, 0);
  assert.equal(row.anchored, true);
  assert.equal(careLabel(row), 'À faire aujourd’hui');
  assert.equal(todoCount([row]), 1, 'le badge compte la première échéance ancrée');
});

test('première échéance future : simple rappel à venir', () => {
  const [row] = computeCareRows({
    tasks: [task({ firstDue: '2026-12-05', every: { n: 10, unit: 'day' } })],
    pigs: [pig('p1')], logs: [], today: '2026-11-30',
  });
  assert.equal(row.due, '2026-12-05');
  assert.equal(row.state, 'upcoming');
  assert.equal(row.delta, 5);
  assert.equal(row.anchored, false);
  assert.equal(careLabel(row), 'Dans 5 jours');
});

test('après la première coche, la prochaine échéance part du jour du tap', () => {
  const base = { tasks: [task({ firstDue: '2026-11-27', every: { n: 10, unit: 'day' } })], pigs: [pig('p1')] };
  const before = computeCareRows({ ...base, logs: [], today: '2026-11-30' })[0];
  assert.equal(before.state, 'today');

  const after = computeCareRows({
    ...base,
    logs: [{ id: 'l1', taskId: 'task-1', pigId: 'p1', date: '2026-11-30' }],
    today: '2026-11-30',
  })[0];
  assert.equal(after.due, '2026-12-10', 'aujourd’hui + 10 jours');
  assert.equal(after.delta, 10);
  assert.equal(after.state, 'upcoming');
  assert.equal(after.anchored, false, 'l’ancrage est consommé');
  assert.equal(after.firstDue, null);
});

test('annuler la coche (Undo) restaure l’état « première échéance ancrée »', () => {
  const base = { tasks: [task({ firstDue: '2026-11-27', every: { n: 10, unit: 'day' } })], pigs: [pig('p1')], today: '2026-11-30' };
  const logged = [{ id: 'l1', taskId: 'task-1', pigId: 'p1', date: '2026-11-30' }];
  assert.equal(computeCareRows({ ...base, logs: logged })[0].state, 'upcoming');
  const undone = computeCareRows({ ...base, logs: [] })[0];
  assert.equal(undone.state, 'today');
  assert.equal(undone.delta, 0);
  assert.equal(undone.anchored, true);
});

test('une occurrence réellement manquée garde le retard normal', () => {
  const [row] = computeCareRows({
    tasks: [task({ firstDue: '2026-11-01', every: { n: 10, unit: 'day' } })],
    pigs: [pig('p1')],
    logs: [{ id: 'l1', taskId: 'task-1', pigId: 'p1', date: '2026-11-05' }],
    today: '2026-12-01',
  });
  assert.equal(row.state, 'overdue');
  assert.equal(row.due, '2026-11-15');
  assert.equal(row.delta, -16);
  assert.equal(careLabel(row), '16 jours de retard');
});

test('un soin sans première échéance garde l’ancien calcul (rétro-compatibilité)', () => {
  const [row] = computeCareRows({
    tasks: [task({ startDate: '2026-11-01', every: { n: 4, unit: 'week' } })],
    pigs: [pig('p1')], logs: [], today: '2026-11-02',
  });
  assert.equal(row.due, '2026-11-29');
  assert.equal(row.state, 'upcoming');
  assert.equal(row.delta, 27);
  assert.equal(row.anchored, false);
});

test('première échéance invalide : ignorée, calcul habituel', () => {
  const [row] = computeCareRows({
    tasks: [task({ firstDue: 'bientôt', startDate: '2026-11-01', every: { n: 4, unit: 'week' } })],
    pigs: [pig('p1')], logs: [], today: '2026-11-02',
  });
  assert.equal(row.due, '2026-11-29');
  assert.equal(row.state, 'upcoming');
  assert.equal(row.anchored, false);
});

/* ------------------------------------------------------------------ */
/* grouping and badge                                                  */
/* ------------------------------------------------------------------ */
test('soin partagé ancré : une ligne, « Tout fait » pour tous, badge inclus', () => {
  const pigs = [pig('p1'), pig('p2'), pig('p3')];
  const tasks = [task({
    id: 'vit', name: 'Vitamine C', scope: 'pigs', pigIds: ['p1', 'p2', 'p3'],
    firstDue: '2026-11-27', every: { n: 10, unit: 'day' },
  })];
  const rows = computeCareRows({ tasks, pigs, logs: [], today: '2026-11-30' });
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.state === 'today' && r.delta === 0));
  assert.equal(todoCount(rows), 3);

  const groups = groupCareRows(rows);
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.equal(g.shared, true);
  assert.equal(g.state, 'today');
  assert.equal(g.due.length, 3, 'les trois cochons sont cochés par « Tout fait »');
  assert.equal(careLabel(g), 'À faire aujourd’hui');
});

test('« Tout fait » puis Undo : les trois cochons reviennent ancrés', () => {
  const pigs = [pig('p1'), pig('p2')];
  const tasks = [task({ id: 'vit', scope: 'pigs', pigIds: ['p1', 'p2'], firstDue: '2026-11-27', every: { n: 10, unit: 'day' } })];
  const logs = [
    { id: 'a', taskId: 'vit', pigId: 'p1', date: '2026-11-30' },
    { id: 'b', taskId: 'vit', pigId: 'p2', date: '2026-11-30' },
  ];
  const done = groupCareRows(computeCareRows({ tasks, pigs, logs, today: '2026-11-30' }))[0];
  assert.equal(done.state, 'upcoming');
  assert.equal(done.due.length, 0);
  const undone = groupCareRows(computeCareRows({ tasks, pigs, logs: [], today: '2026-11-30' }))[0];
  assert.equal(undone.state, 'today');
  assert.equal(undone.due.length, 2);
});

/* ------------------------------------------------------------------ */
/* free frequency: parsing and labels                                  */
/* ------------------------------------------------------------------ */
test('fréquence libre : entiers de 1 à 365, rien d’autre', () => {
  for (const ok of ['1', '2', '10', '365', 1, 10, 365]) assert.equal(isValidFrequencyInput(ok), true, String(ok));
  for (const bad of ['', ' ', '0', '-1', '2.5', '3,5', 'abc', '366', '1000', null, undefined, NaN]) {
    assert.equal(isValidFrequencyInput(bad), false, String(bad));
  }
});

test('normalizeEvery ne produit jamais NaN et borne à 1…365', () => {
  assert.deepEqual(normalizeEvery({ n: '10', unit: 'day' }), { n: 10, unit: 'day' });
  assert.deepEqual(normalizeEvery({ n: 'abc', unit: 'week' }), { n: 1, unit: 'week' });
  assert.deepEqual(normalizeEvery({ n: 0, unit: 'month' }), { n: 1, unit: 'month' });
  assert.deepEqual(normalizeEvery({ n: 999, unit: 'day' }), { n: 365, unit: 'day' });
  assert.deepEqual(normalizeEvery({ n: 2.6, unit: 'day' }), { n: 3, unit: 'day' });
  assert.deepEqual(normalizeEvery({ n: 4, unit: 'fortnight' }), { n: 4, unit: 'day' });
  assert.deepEqual(normalizeEvery(null), { n: 1, unit: 'day' });
  assert.ok(!Number.isNaN(normalizeEvery({ n: 'x' }).n));
});

test('libellés français de fréquence, singuliers et pluriels', () => {
  setLocale('fr');
  assert.equal(everyTitle({ n: 10, unit: 'day' }), 'Tous les 10 jours');
  assert.equal(everyTitle({ n: 3, unit: 'week' }), 'Toutes les 3 semaines');
  assert.equal(everyTitle({ n: 2, unit: 'month' }), 'Tous les 2 mois');
  assert.equal(everyTitle({ n: 1, unit: 'day' }), 'Chaque jour');
  assert.equal(everyTitle({ n: 1, unit: 'week' }), 'Chaque semaine');
  assert.equal(everyTitle({ n: 1, unit: 'month' }), 'Chaque mois');
  /* En ligne après un nom, la phrase reste en minuscules. */
  assert.equal(everyLabel({ n: 10, unit: 'day' }), 'tous les 10 jours');
  assert.equal(everyLabel({ n: 1, unit: 'week' }), 'chaque semaine');
  /* Jamais d’anglais dans l’interface française. */
  const labels = [1, 2, 10].flatMap((n) => ['day', 'week', 'month'].map((unit) => everyTitle({ n, unit })));
  assert.ok(labels.every((label) => !/every/i.test(label)));
  setLocale('en');
  assert.equal(everyTitle({ n: 10, unit: 'day' }, 'en'), 'Every 10 days');
  assert.equal(everyTitle({ n: 1, unit: 'week' }, 'en'), 'Every week');
  setLocale('fr');
});

/* ------------------------------------------------------------------ */
/* backups                                                             */
/* ------------------------------------------------------------------ */
const LEGACY_TASK = {
  id: 'task-vit', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' },
  scope: 'pigs', pigIds: ['pig-0001'], startDate: '2026-11-01',
  paused: false, archivedAt: null, isDefault: true, createdAt: '2026-11-01T08:00:00.000Z',
};
const snapshotWith = (tasks) => ({
  pigs: [{ id: 'pig-0001', name: 'Choupi', photo: null, birthdate: null, notes: '', createdAt: '2026-01-01T09:00:00.000Z' }],
  weights: [], tasks, logs: [], symptoms: [], photos: [], visits: [],
});

test('un ancien backup sans firstDue reste valide', () => {
  assert.deepEqual(validateSnapshot(snapshotWith([LEGACY_TASK])), []);
});

test('un backup avec firstDue valide est accepté, une date cassée est refusée', () => {
  const ok = { ...LEGACY_TASK, firstDue: '2026-11-27' };
  assert.deepEqual(validateSnapshot(snapshotWith([ok])), []);
  const broken = { ...LEGACY_TASK, firstDue: '27/11/2026' };
  const errors = validateSnapshot(snapshotWith([broken]));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /première échéance invalide/);
});

test('aller-retour JSON : les nouveaux champs survivent à l’export/import', () => {
  const taskWithFirst = { ...LEGACY_TASK, firstDue: '2026-11-27', every: { n: 3, unit: 'week' } };
  const payload = { app: 'wheekly', version: 2, exportedAt: '2026-11-30T10:00:00.000Z', data: snapshotWith([taskWithFirst]) };
  const restored = JSON.parse(JSON.stringify(payload));
  assert.equal(restored.data.tasks[0].firstDue, '2026-11-27');
  assert.deepEqual(restored.data.tasks[0].every, { n: 3, unit: 'week' });
  assert.deepEqual(validateSnapshot(restored.data), []);

  /* Un ancien export, sans le champ, s’importe toujours. */
  const legacy = JSON.parse(JSON.stringify({ app: 'wheekly', version: 2, data: snapshotWith([LEGACY_TASK]) }));
  assert.equal(legacy.data.tasks[0].firstDue, undefined);
  assert.deepEqual(validateSnapshot(legacy.data), []);
});

test('le calcul reste juste après un aller-retour JSON', () => {
  const taskWithFirst = { ...LEGACY_TASK, firstDue: '2026-11-27', every: { n: 10, unit: 'day' } };
  const roundTrip = JSON.parse(JSON.stringify(taskWithFirst));
  const [row] = computeCareRows({ tasks: [roundTrip], pigs: [pig('pig-0001')], logs: [], today: '2026-11-30' });
  assert.equal(row.state, 'today');
  assert.equal(row.anchored, true);
  assert.equal(daysBetween('2026-11-27', '2026-11-30'), 3, 'la date de départ est bien 3 jours avant');
});

test('taskEvery tolère encore l’ancienne forme everyDays', () => {
  assert.deepEqual(taskEvery({ everyDays: 14 }), { n: 14, unit: 'day' });
  assert.deepEqual(taskEvery({ every: { n: 3, unit: 'month' }, everyDays: 2 }), { n: 3, unit: 'month' });
  assert.deepEqual(taskEvery({}), { n: 1, unit: 'day' });
});
