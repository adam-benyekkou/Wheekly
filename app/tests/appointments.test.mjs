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
  appointmentsForToday, appointmentWhen, clockLabel, migrateSnapshotToV4, validateSnapshot, vetAppointmentRows,
  todayISO, addDays, APPOINTMENT_LIMITS,
} from '../js/model.js';
import { setLocale, t } from '../js/i18n/index.js';
const t_fr = (key) => t(key, {}, 'fr');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

setLocale('fr');

/* forms.js and views/vet.js pull ui.js, which wires document listeners when it
   loads. A stub is enough: these checks only render markup strings. */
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

const { appointmentFormHTML, addVetoSheetHTML, visitFormHTML } = await import('../js/forms.js');
const { appointmentRowHTML, vetUpcomingHTML } = await import('../js/views/vet.js');
const { appointmentEvents, appointmentCalendarEvent, buildICS, calendarEvents, endClock } = await import('../js/ics.js');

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

test('a passed day stays on Véto so its visit can be logged', () => {
  const list = [
    appt({ id: 'appt-future', title: 'Futur', date: addDays(TODAY, 4) }),
    appt({ id: 'appt-past-old', title: 'Vieux passé', date: addDays(TODAY, -20) }),
    appt({ id: 'appt-past-new', title: 'Passé récent', date: addDays(TODAY, -2) }),
    appt({ id: 'appt-undated', title: 'À prendre' }),
  ];
  const ids = vetAppointmentRows(list, TODAY).map((a) => a.id);
  assert.deepEqual(ids, ['appt-future', 'appt-past-new', 'appt-past-old', 'appt-undated']);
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
test('the clock reads 24-hour time in both languages', () => {
  /* en-GB, like the dates it sits next to: "14:00", never "2:00 PM". */
  assert.equal(clockLabel('14:00', 'fr'), '14 h');
  assert.equal(clockLabel('14:30', 'fr'), '14 h 30');
  assert.equal(clockLabel('14:00', 'en'), '14:00');
  assert.equal(clockLabel('09:05', 'en'), '09:05');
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

/* ---------------------------------------------------------------- */
/* the sheets                                                       */
/* ---------------------------------------------------------------- */
const PIGS = [
  { id: 'pig-ophelia', name: 'Ophélia', photo: null },
  { id: 'pig-morticia', name: 'Morticia', photo: null },
];

test('from a Chon page the appointment form locks the Chon', () => {
  const locked = appointmentFormHTML('pig-ophelia', PIGS, null, true);
  assert.doesNotMatch(locked, /type="radio" name="pigId"/);
  assert.match(locked, /class="pig-locked"/);
  assert.match(locked, /<input type="hidden" name="pigId" value="pig-ophelia">/);
  /* From Véto it asks: radio rows, each with the face. */
  const picker = appointmentFormHTML('pig-ophelia', PIGS, null, false);
  assert.match(picker, /class="pig-checks" role="radiogroup"/);
  assert.match(picker, /type="radio" name="pigId"/);
});

test('the date starts empty and the toggle mirrors "Date inconnue"', () => {
  const html = appointmentFormHTML('', PIGS);
  assert.match(html, /<input id="appt-date" name="date" type="date" value="" disabled>/);
  assert.match(html, /<label class="row-check"><input type="checkbox" name="noDate" checked>/);
  assert.match(html, new RegExp(t_fr('form.appointment.no_date_toggle')));
  /* An edited dated row keeps its day and leaves the toggle unchecked. */
  const dated = appointmentFormHTML('pig-ophelia', PIGS, appt({ date: '2026-12-20', time: '14:00' }), true);
  assert.match(dated, /name="date" type="date" value="2026-12-20"/);
  assert.doesNotMatch(dated, /name="noDate" checked/);
});

test('the Véto screen has one add button and a two-choice sheet', () => {
  const vet = read('js', 'views', 'vet.js');
  assert.equal((vet.match(/data-action="open-add-veto-sheet"/g) || []).length, 1);
  assert.equal((vet.match(/data-action="add-appointment"/g) || []).length, 0);
  const sheet = addVetoSheetHTML();
  assert.match(sheet, /data-action="add-appointment"/);
  assert.match(sheet, /data-action="open-visit-form"/);
  /* Locked from a Chon page, both choices carry that Chon. */
  assert.match(addVetoSheetHTML('pig-ophelia'), /data-action="add-appointment" data-pig="pig-ophelia"/);
});

test('a past row offers one tap to log the visit; an undated one a date', () => {
  const pig = PIGS[0];
  const past = appointmentRowHTML(appt({ date: '2026-12-01' }), pig, '', TODAY);
  assert.match(past, /data-action="appointment-to-visit"/);
  assert.match(past, /data-action="cancel-appointment"/);
  assert.doesNotMatch(past, /data-action="appointment-date"/);

  const undated = appointmentRowHTML(appt(), pig, '', TODAY);
  assert.match(undated, /data-action="appointment-date"/);
  assert.match(undated, /data-action="cancel-appointment"/);
  assert.doesNotMatch(undated, /appointment-to-visit/);

  /* Never a reproach for a row that has been waiting for months. */
  const old = appointmentRowHTML(appt({ createdAt: '2025-01-01T09:00:00.000Z' }), pig, '', TODAY);
  assert.doesNotMatch(old, /retard|late|en retard/i);
  assert.match(old, /Date pas encore fixée/);
});

test('the upcoming list keeps dated rows before "à prendre"', () => {
  const html = vetUpcomingHTML([
    appt({ id: 'appt-undated', title: 'À prendre' }),
    appt({ id: 'appt-dated', title: 'Contrôle', date: '2026-12-20' }),
  ], new Map(PIGS.map((p) => [p.id, p])), new Map(), TODAY);
  assert.ok(html.indexOf('Contrôle') < html.indexOf('À prendre'));
  assert.match(vetUpcomingHTML([], new Map(), new Map(), TODAY), /Aucun rendez-vous à venir/);
});

test('a visit logged from an appointment can carry the link', () => {
  const prefill = { pigId: 'pig-ophelia', date: '2026-12-01', reason: 'Contrôle', symptomId: null, cost: null, invoice: null };
  const html = visitFormHTML('pig-ophelia', PIGS, prefill, true, [], '', 'appt-0001');
  assert.match(html, /<input type="hidden" name="appointmentId" value="appt-0001">/);
  assert.match(html, /value="Contrôle"/);
  assert.match(html, /value="2026-12-01"/);
  /* Editing a normal visit adds no link field. */
  assert.doesNotMatch(visitFormHTML('pig-ophelia', PIGS, { id: 'v-0001', pigId: 'pig-ophelia', date: '2026-11-20', reason: 'Griffes' }), /appointmentId/);
});

/* ---------------------------------------------------------------- */
/* calendar export                                                  */
/* ---------------------------------------------------------------- */
test('an appointment with a time becomes a one-hour timed event', () => {
  const events = appointmentEvents({
    appointments: [appt({ date: '2026-12-20', time: '14:00' })],
    pigs: PIGS, today: TODAY,
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].uid, 'appointment-appt-0001@wheekly.app');
  assert.equal(events[0].time, '14:00');
  const ics = buildICS(events, { now: new Date('2026-12-04T10:00:00Z') });
  assert.match(ics, /DTSTART:20261220T140000/);
  assert.match(ics, /DTEND:20261220T150000/);
  assert.match(ics, /TRIGGER:-PT1H/);
  assert.doesNotMatch(ics, /DTSTART;VALUE=DATE:20261220/);
});

test('an appointment without a time is an all-day event, alarm at 9 am Paris in UTC', () => {
  const [event] = appointmentEvents({ appointments: [appt({ date: '2026-12-20' })], pigs: PIGS, today: TODAY });
  assert.equal(event.time, null);
  const ics = buildICS([event], { now: new Date('2026-12-04T10:00:00Z') });
  assert.match(ics, /DTSTART;VALUE=DATE:20261220/);
  /* 9 am is the person's local morning, not a fixed instant: for a DATE
     start the relative trigger counts from local midnight (RFC 5545 §3.8.6.3),
     so it rings at 09:00 in every timezone and on both sides of a DST change.
     The old 08:00Z drifted to 10 am in summer — this test used to pin it. */
  assert.match(ics, /TRIGGER;RELATED=START:PT9H/);
  assert.doesNotMatch(ics, /VALUE=DATE-TIME:/);
});

test('undated, past, done and cancelled appointments never leave the phone', () => {
  const list = [
    appt({ id: 'appt-undated' }),
    appt({ id: 'appt-past', date: '2026-12-01' }),
    appt({ id: 'appt-done', date: '2026-12-20', status: 'done' }),
    appt({ id: 'appt-cancelled', date: '2026-12-20', status: 'cancelled' }),
    appt({ id: 'appt-ok', date: '2026-12-20' }),
  ];
  assert.deepEqual(appointmentEvents({ appointments: list, today: TODAY }).map((e) => e.uid), ['appointment-appt-ok@wheekly.app']);
  assert.equal(appointmentCalendarEvent({ appointment: list[0], today: TODAY }), null);
});

test('the full export includes appointments, and the settings flag turns them off', () => {
  const data = { appointments: [appt({ date: '2026-12-20' })], pigs: PIGS, today: TODAY };
  assert.equal(calendarEvents({ ...data, include: {} }).length, 1);
  assert.equal(calendarEvents({ ...data, include: { appointments: false } }).length, 0);
});

test('the one-hour span never crosses midnight', () => {
  assert.equal(endClock('14:00'), '15:00');
  assert.equal(endClock('09:30'), '10:30');
  assert.equal(endClock('23:15'), '23:59');
  assert.equal(endClock(''), '');
});

/* ---------------------------------------------------------------- */
/* where the rows show up                                           */
/* ---------------------------------------------------------------- */
test('Today shows a planned visit for today or tomorrow, without a badge', () => {
  const home = read('js', 'views', 'home.js');
  assert.match(home, /appointmentsForToday/);
  assert.match(home, /appt\.heading/);
  /* A calendar icon in a check circle would read as an alert: there is none. */
  const row = home.slice(home.indexOf('function thenRowAppointment'), home.indexOf('function thenRowDose'));
  assert.doesNotMatch(row, /pill|alert|check-btn/);
});

test('both PDFs print the upcoming appointments, with no advice line', () => {
  const pdf = read('js', 'pdf.js');
  assert.equal((pdf.match(/t\('pdf\.appointments'\)/g) || []).length, 4, 'pig + family, PDF and print fallback');
  assert.match(pdf, /pdf\.no_appointments/);
  assert.doesNotMatch(pdf, /conseil|should|devriez/i);
});
