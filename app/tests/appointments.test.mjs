/* Wheekly — vet appointments (v4).
   What these tests protect:
     - the appointments store is additive: DB v4, old rows untouched, an old
       backup without the list imports with none;
     - "à prendre" (no date) is a real state and never shows as late, however
       long it has been waiting;
     - one appointment belongs to one Chon;
     - the words ("demain à 14 h", "dans 3 jours") are plural-safe and never
       produce NaN;
     - what a backup carries is what comes back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  normalizeAppointment, appointmentIsUpcoming, appointmentIsPast, upcomingAppointments,
  appointmentsForToday, appointmentWhen, clockLabel, migrateSnapshotToV4, validateSnapshot,
  todayISO, addDays, APPOINTMENT_LIMITS,
} from '../js/model.js';
import { setLocale } from '../js/i18n/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

setLocale('fr');
const TODAY = '2026-12-04';
const PIG = 'pig-ophelia';

const appt = (over = {}) => normalizeAppointment({
  id: 'appt-0001', pigId: PIG, title: 'Contrôle', status: 'open',
  date: null, time: null, place: '', notes: '', concernId: null, visitId: null,
  createdAt: '2026-12-01T09:00:00.000Z', doneAt: null, ...over,
});

/* ---------------------------------------------------------------- */
/* the store and the schema                                         */
/* ---------------------------------------------------------------- */
test('the database moves to v4 and only adds appointments', () => {
  const db = read('js', 'db.js');
  assert.match(db, /DB_VERSION = 4/);
  assert.match(db, /appointments: \{ keyPath: 'id', indexes: \[\['pigId'\], \['date'\]\] \}/);
  /* Every v3 store is still declared: a migration never removes one. */
  for (const store of ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments']) {
    assert.match(db, new RegExp(`${store}: \\{ keyPath`));
  }
});

/* ---------------------------------------------------------------- */
/* the record                                                       */
/* ---------------------------------------------------------------- */
test('an appointment is normalised without inventing anything', () => {
  const a = appt({ title: '  Griffes ', place: ' Clinique ', time: '14:00' });
  assert.equal(a.title, 'Griffes');
  assert.equal(a.place, 'Clinique');
  /* A time without a date means nothing: it is dropped, not guessed. */
  assert.equal(a.time, null);
  assert.equal(a.date, null);
  assert.equal(a.status, 'open');
});

test('an unknown state falls back to open, never to done', () => {
  assert.equal(appt({ status: 'nonsense' }).status, 'open');
  assert.equal(appt({ status: 'cancelled' }).status, 'cancelled');
  assert.equal(appt({ status: 'done' }).status, 'done');
});

test('a time is kept only when it is a real 24 h time', () => {
  assert.equal(appt({ date: TODAY, time: '14:30' }).time, '14:30');
  assert.equal(appt({ date: TODAY, time: '24:00' }).time, null);
  assert.equal(appt({ date: TODAY, time: '9:5' }).time, null);
});

/* ---------------------------------------------------------------- */
/* states                                                           */
/* ---------------------------------------------------------------- */
test('an undated appointment is never past, however old it is', () => {
  const a = appt({ createdAt: '2025-01-01T09:00:00.000Z' });
  assert.equal(appointmentIsUpcoming(a, TODAY), true);
  assert.equal(appointmentIsPast(a, TODAY), false);
});

test('a dated appointment becomes past the day after, not before', () => {
  const a = appt({ date: '2026-12-03' });
  assert.equal(appointmentIsPast(a, '2026-12-03'), false);
  assert.equal(appointmentIsPast(a, TODAY), true);
  assert.equal(appointmentIsUpcoming(a, TODAY), false);
});

test('done and cancelled appointments are never upcoming nor past', () => {
  for (const status of ['done', 'cancelled']) {
    const a = appt({ status, date: '2026-12-01' });
    assert.equal(appointmentIsUpcoming(a, TODAY), false);
    assert.equal(appointmentIsPast(a, TODAY), false);
  }
});

test('upcoming rows read dated first, then "à prendre" last', () => {
  const list = [
    appt({ id: 'appt-undated', title: 'À prendre', createdAt: '2026-11-01T09:00:00.000Z' }),
    appt({ id: 'appt-late-date', title: 'Décembre', date: '2026-12-20' }),
    appt({ id: 'appt-early-date', title: 'Demain', date: '2026-12-05' }),
    appt({ id: 'appt-past', title: 'Passé', date: '2026-11-30' }),
    appt({ id: 'appt-done', title: 'Fait', status: 'done', date: '2026-12-06' }),
  ];
  const ids = upcomingAppointments(list, TODAY).map((a) => a.id);
  assert.deepEqual(ids, ['appt-early-date', 'appt-late-date', 'appt-undated']);
});

test('today knows about today and tomorrow only', () => {
  const list = [
    appt({ id: 'appt-today', title: 'Aujourd’hui', date: TODAY, time: '09:00' }),
    appt({ id: 'appt-tomorrow', title: 'Demain', date: addDays(TODAY, 1), time: '14:00' }),
    appt({ id: 'appt-later', title: 'Plus tard', date: addDays(TODAY, 5) }),
    appt({ id: 'appt-undated', title: 'À prendre' }),
  ];
  const ids = appointmentsForToday(list, TODAY).map((a) => a.id);
  assert.deepEqual(ids, ['appt-today', 'appt-tomorrow']);
});

/* ---------------------------------------------------------------- */
/* words                                                            */
/* ---------------------------------------------------------------- */
test('the time reads "14 h", "14 h 30" in French and "2 PM" in English', () => {
  assert.equal(clockLabel('14:00', 'fr'), '14 h');
  assert.equal(clockLabel('14:30', 'fr'), '14 h 30');
  assert.equal(clockLabel('14:00', 'en'), '2:00 PM');
  assert.equal(clockLabel('09:05', 'en'), '9:05 AM');
  assert.equal(clockLabel('', 'fr'), '');
  assert.equal(clockLabel('nonsense', 'fr'), '');
});

test('"demain à 14 h", "dans 3 jours", plurals included', () => {
  assert.equal(appointmentWhen(appt({ date: TODAY, time: '14:00' }), TODAY, 'fr'), 'aujourd’hui à 14 h');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 1) }), TODAY, 'fr'), 'demain');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 1), time: '14:00' }), TODAY, 'fr'), 'demain à 14 h');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 3) }), TODAY, 'fr'), 'dans 3 jours');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 2) }), TODAY, 'fr'), 'dans 2 jours');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 3), time: '14:00' }), TODAY, 'fr'), 'dans 3 jours · 14 h');
});

test('no date means no words, and never NaN', () => {
  assert.equal(appointmentWhen(appt(), TODAY, 'fr'), null);
  assert.equal(appointmentWhen(null, TODAY, 'fr'), null);
  const far = appointmentWhen(appt({ date: addDays(TODAY, 400) }), TODAY, 'fr');
  assert.ok(typeof far === 'string' && far.length > 0);
  assert.doesNotMatch(far, /NaN|undefined/);
});

test('past dates read calmly in both languages', () => {
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, -1) }), TODAY, 'fr'), 'hier');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, -4) }), TODAY, 'fr'), 'il y a 4 jours');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, -4) }), TODAY, 'en'), '4 days ago');
  assert.equal(appointmentWhen(appt({ date: addDays(TODAY, 2) }), TODAY, 'en'), 'in 2 days');
});

/* ---------------------------------------------------------------- */
/* migration and validation                                         */
/* ---------------------------------------------------------------- */
test('an old backup without appointments imports with an empty list', () => {
  const old = { pigs: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [] };
  const next = migrateSnapshotToV4(old);
  assert.deepEqual(next.appointments, []);
  /* The v3 pass still runs: treatments appear, empty, and nothing is lost. */
  assert.deepEqual(next.treatments, []);
  assert.equal(validateSnapshot(next).length, 0);
});

test('existing rows are left untouched when appointments arrive', () => {
  const pig = { id: PIG, name: 'Ophélia', createdAt: '2026-01-01T09:00:00.000Z' };
  const next = migrateSnapshotToV4({ pigs: [pig], appointments: [appt({ date: TODAY, time: '10:00' })] });
  assert.deepEqual(next.pigs, [pig]);
  assert.equal(next.appointments.length, 1);
  assert.equal(next.appointments[0].time, '10:00');
});

test('a damaged appointment is refused before touching the database', () => {
  const base = { pigs: [], appointments: [] };
  const withOne = (over) => ({ ...base, appointments: [normalizeAppointment({ id: 'appt-0001', pigId: PIG, title: 'Contrôle', status: 'open', ...over })] });
  /* Raw rows, as they would arrive from a hand-edited file. */
  const raw = (over) => ({ ...base, appointments: [{ id: 'appt-0001', pigId: PIG, title: 'Contrôle', status: 'open', ...over }] });

  assert.equal(validateSnapshot(withOne({})).length, 0);

  assert.ok(validateSnapshot(raw({ id: 'x' })).length > 0);
  assert.ok(validateSnapshot(raw({ status: 'weird' })).length > 0);
  assert.ok(validateSnapshot(raw({ date: '2026-02-31' })).length > 0);
  assert.ok(validateSnapshot(raw({ time: '25:00' })).length > 0);
  assert.ok(validateSnapshot(raw({ title: '   ' })).length > 0);
  assert.ok(validateSnapshot(raw({ place: 'x'.repeat(APPOINTMENT_LIMITS.place + 1) })).length > 0);
  assert.ok(validateSnapshot(raw({ visitId: 'no' })).length > 0);
});
