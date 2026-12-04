/* Wheekly — daily doses for a multi-dose treatment.
   What these tests protect:
     - `doses` is an optional field on the treatment, not a new table, and an
       old record (or backup) without it keeps working;
     - one tap = one dose, undo removes the last one of *today* only;
     - the counter resets at the phone's local midnight, never at UTC's;
     - a finished course stops counting by itself (end date), and a missed
       dose is never signalled. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const store = new Map();
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  getElementById() { return null; },
  documentElement: {},
  body: {},
};
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};

import {
  normalizeTreatment, normalizeDoses, doseTarget, dosesOn, doseProgress, doseActive,
  addDose, removeDose, isoDate, validateSnapshot, migrateSnapshotToV4, todayISO,
} from '../js/model.js';
import { setLocale, t } from '../js/i18n/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

setLocale('fr');

const treatment = (over = {}) => normalizeTreatment({
  id: 'treat-0001', pigId: 'pig-ophelia', symptomId: null, name: 'Antibiotique',
  dose: '0,5 ml', form: '', frequency: '', perDay: 2, startDate: '2026-12-01',
  endDate: '2026-12-10', durationDays: null, status: 'active', notes: '',
  remind: true, taskId: null, createdAt: '2026-12-01T09:00:00.000Z', ...over,
});

/** A local Date, so the test never depends on the machine's zone offset. */
const local = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min, 0);

/* ---------------------------------------------------------------- */
/* the field                                                        */
/* ---------------------------------------------------------------- */
test('doses are optional and an old treatment normalises to an empty log', () => {
  assert.deepEqual(treatment().doses, []);
  assert.deepEqual(normalizeTreatment({ id: 't', pigId: 'p', name: 'x', startDate: '2026-12-01' }).doses, []);
  const kept = treatment({ doses: [{ date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' }] });
  assert.equal(kept.doses.length, 1);
});

test('malformed entries are dropped, never guessed', () => {
  assert.deepEqual(normalizeDoses('nope'), []);
  assert.deepEqual(normalizeDoses([{ date: '2026-02-31', at: 'x' }]), []);
  assert.deepEqual(normalizeDoses([{ date: '2026-12-04', at: 'not a date' }]), []);
  assert.deepEqual(normalizeDoses([null, 3]), []);
  assert.equal(normalizeDoses([{ date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' }]).length, 1);
});

test('the per-day target only exists for 2+ doses a day', () => {
  assert.equal(doseTarget(treatment()), 2);
  assert.equal(doseTarget(treatment({ perDay: 1 })), 1);
  assert.equal(doseTarget(treatment({ perDay: 0 })), 0);
  assert.equal(doseTarget(treatment({ perDay: 26 })), 24, 'clamped, never rejected silently');
  assert.equal(doseTarget(treatment({ perDay: 0 })), 0);
  assert.equal(doseActive(treatment({ perDay: 1 }), '2026-12-04'), false);
  assert.equal(doseActive(treatment(), '2026-12-04'), true);
});

/* ---------------------------------------------------------------- */
/* the counter                                                      */
/* ---------------------------------------------------------------- */
test('one tap adds one dose on the phone’s local day', () => {
  const now = local(2026, 12, 4, 23, 30);
  const next = addDose(treatment(), now);
  assert.equal(next.length, 1);
  assert.equal(next[0].date, '2026-12-04');
  assert.equal(next[0].at, now.toISOString());
  assert.equal(dosesOn({ doses: next }, '2026-12-04').length, 1);
  assert.equal(doseProgress({ ...treatment(), doses: next }, '2026-12-04').label, '1 sur 2');
});

test('the counter never goes past N on N', () => {
  let record = treatment();
  record = { ...record, doses: addDose(record, local(2026, 12, 4, 8)) };
  record = { ...record, doses: addDose(record, local(2026, 12, 4, 20)) };
  const progress = doseProgress(record, '2026-12-04');
  assert.deepEqual([progress.done, progress.total], [2, 2]);
  /* A third tap is refused by the action, and the counter caps anyway. */
  assert.equal(doseProgress({ ...record, doses: addDose(record, local(2026, 12, 4, 22)) }, '2026-12-04').done, 2);
});

test('undo removes the last dose of today, not yesterday’s', () => {
  let record = { ...treatment(), doses: [
    { date: '2026-12-03', at: '2026-12-03T08:00:00.000Z' },
    { date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' },
  ] };
  record = { ...record, doses: removeDose(record, '2026-12-04') };
  assert.deepEqual(record.doses.map((d) => d.date), ['2026-12-03']);
  /* Nothing on that day: the list is returned unchanged. */
  assert.equal(removeDose(record, '2026-12-04').length, 1);
});

test('the counter starts again at the next local day', () => {
  const record = { ...treatment(), doses: [
    { date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' },
    { date: '2026-12-04', at: '2026-12-04T20:00:00.000Z' },
  ] };
  assert.equal(doseProgress(record, '2026-12-04').label, '2 sur 2');
  assert.equal(doseProgress(record, '2026-12-05').label, '0 sur 2');
  /* The journal itself is kept: nothing is erased at midnight. */
  assert.equal(record.doses.length, 2);
});

test('local midnight is the boundary, whatever the timezone offset', () => {
  /* 23:30 local on the 4th is still the 4th; 00:10 local on the 5th is not. */
  assert.equal(isoDate(local(2026, 12, 4, 23, 30)), '2026-12-04');
  assert.equal(isoDate(local(2026, 12, 5, 0, 10)), '2026-12-05');
  const evening = addDose(treatment(), local(2026, 12, 4, 23, 30));
  const morning = addDose({ ...treatment(), doses: evening }, local(2026, 12, 5, 0, 10));
  assert.equal(doseProgress({ ...treatment(), doses: morning }, '2026-12-04').done, 1);
  assert.equal(doseProgress({ ...treatment(), doses: morning }, '2026-12-05').done, 1);
});

test('a course stops counting on its own last day', () => {
  const record = treatment({ endDate: '2026-12-10' });
  assert.equal(doseActive(record, '2026-12-10'), true);
  assert.equal(doseActive(record, '2026-12-11'), false);
  assert.equal(doseActive(treatment({ startDate: '2026-12-06' }), '2026-12-04'), false);
  assert.equal(doseActive(treatment({ status: 'done' }), '2026-12-04'), false);
});

test('a missed dose is never called out', () => {
  const record = treatment();
  const progress = doseProgress(record, '2026-12-04');
  assert.equal(progress.label, '0 sur 2');
  assert.doesNotMatch(progress.label, /retard|late|oubli|missed/i);
  assert.equal(t('dose.full', {}, 'fr').includes('notées'), true);
});

/* ---------------------------------------------------------------- */
/* backup                                                           */
/* ---------------------------------------------------------------- */
test('a backup keeps the dose log, and an old one imports with none', () => {
  const doses = [{ date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' }];
  const next = migrateSnapshotToV4({
    pigs: [], appointments: [],
    treatments: [{ id: 'treat-0001', pigId: 'pig-ophelia', name: 'Antibiotique', startDate: '2026-12-01', status: 'active', perDay: 2, doses }],
  });
  assert.deepEqual(next.treatments[0].doses, doses);
  assert.equal(validateSnapshot(next).length, 0);

  const old = migrateSnapshotToV4({ pigs: [], treatments: [{ id: 'treat-0001', pigId: 'pig-ophelia', name: 'Antibiotique', startDate: '2026-12-01', status: 'active' }] });
  assert.deepEqual(old.treatments[0].doses, []);
  assert.equal(validateSnapshot(old).length, 0);
});

test('a damaged dose log is refused before the database is touched', () => {
  const raw = (doses) => ({
    pigs: [],
    treatments: [{ id: 'treat-0001', pigId: 'pig-ophelia', name: 'Antibiotique', startDate: '2026-12-01', status: 'active', perDay: 2, doses }],
  });
  assert.ok(validateSnapshot(raw([{ date: '2026-13-01', at: 'x' }])).length > 0);
  assert.ok(validateSnapshot(raw([{ date: '2026-12-04' }])).length > 0);
  assert.ok(validateSnapshot(raw('nope')).length > 0);
  assert.equal(validateSnapshot(raw([])).length, 0);
});

/* ---------------------------------------------------------------- */
/* the screen                                                       */
/* ---------------------------------------------------------------- */
test('the concern screen shows the counter and its two gestures', async () => {
  const { doseRowHTML } = await import('../js/views/photos.js');
  const record = { id: 'treat-0001', name: 'Antibiotique', perDay: 2, startDate: '2026-12-01', endDate: '2026-12-10', status: 'active', doses: [{ date: '2026-12-04', at: '2026-12-04T08:00:00.000Z' }] };
  const html = doseRowHTML(record, '2026-12-04');
  assert.match(html, /Antibiotique · 1 sur 2/);
  assert.match(html, /data-action="dose-add"/);
  assert.match(html, /data-action="dose-undo"/);
  /* At zero there is nothing to undo. */
  assert.doesNotMatch(doseRowHTML(record, '2026-12-05'), /dose-undo/);
  /* A single daily dose is not a counter. */
  assert.equal(doseRowHTML({ ...record, perDay: 1 }, '2026-12-04'), '');
  /* A finished course shows nothing. */
  assert.equal(doseRowHTML(record, '2026-12-11'), '');
});

test('Today carries a reminded multi-dose course and nothing else', () => {
  const home = read('js', 'views', 'home.js');
  assert.match(home, /doseActive/);
  assert.match(home, /x\.remind/);
  assert.match(home, /data-action="dose-add"/);
  assert.match(home, /data-action="dose-undo"/);
});
