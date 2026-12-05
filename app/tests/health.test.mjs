/* Wheekly — health concerns, treatments and how long things last.
   What these tests protect:
     - v2 → v3 adds one store and rewrites nothing;
     - free-text treatments validate without ever inventing a dose;
     - active/done follows the dates, and "since / how long" reads right in
       French and English with real plurals, past and future days;
     - a reminder task disappears with its treatment, and only it;
     - the sheet opened from a Chon has no Chon picker and one add button;
     - an old backup without treatments still imports, and a new one round-trips.
*/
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

const {
  treatmentStatus, treatmentEnd, treatmentTiming, treatmentSummary, treatmentRecap,
  durationLabel, sinceLabel, spanLabel, spanDays, concernTiming,
  migrateSnapshotToV3, normalizeTreatment, validateSnapshot, dropDoneTreatmentRows,
  todayISO,
} = await import('../js/model.js');
const { treatmentFormHTML, pigFormHTML, visitFormHTML } = await import('../js/forms.js');
const { setLocale } = await import('../js/i18n/index.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

const PIG = { id: 'pig-ophelia', name: 'Ophélia', photo: null, createdAt: '2026-01-01T09:00:00.000Z' };

const treatment = (over = {}) => ({
  id: 'treat-0001', pigId: PIG.id, symptomId: null, name: 'Antibiotique',
  dose: '0,5 ml', form: '', frequency: '2 fois par jour', perDay: null,
  startDate: '2026-12-02', endDate: '2026-12-12', durationDays: null,
  status: 'active', notes: '', remind: false, taskId: null, createdAt: null,
  ...over,
});

test('v2 → v3 keeps every row untouched and only adds an empty treatments list', () => {
  const snapshot = {
    pigs: [PIG],
    weights: [{ id: 'w-0001', pigId: PIG.id, grams: 900, at: '2026-11-01' }],
    tasks: [{ id: 'task-1', name: 'Vitamine C' }],
    logs: [{ id: 'log-1', taskId: 'task-1', date: '2026-11-01' }],
    symptoms: [{ id: 's-0001', pigId: PIG.id, title: 'Nez', status: 'open', startDate: '2026-11-01' }],
    photos: [],
    visits: [],
  };
  const v3 = migrateSnapshotToV3(snapshot);
  assert.deepEqual(v3.treatments, []);
  for (const key of Object.keys(snapshot)) assert.equal(v3[key], snapshot[key], `${key} is the same array`);
  assert.equal(todayISO().length, 10);
});

test('an old backup without treatments stays valid, a new one validates too', () => {
  setLocale('fr');
  const base = { pigs: [PIG], weights: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [] };
  assert.deepEqual(validateSnapshot(base), []);
  const withTreatment = migrateSnapshotToV3({ ...base, treatments: [treatment()] });
  assert.deepEqual(validateSnapshot(withTreatment), []);
});

test('a bad treatment is refused, a short one is kept', () => {
  setLocale('fr');
  const base = { pigs: [PIG], weights: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [] };
  const bad = migrateSnapshotToV3({ ...base, treatments: [treatment({ status: 'maybe' })] });
  assert.equal(bad.treatments[0].status, 'active', 'normalisation keeps a known status');
  const errors = validateSnapshot({ ...base, treatments: [treatment({ status: 'maybe' })] });
  assert.equal(errors.length, 1);
  const longDose = validateSnapshot({ ...base, treatments: [treatment({ dose: 'x'.repeat(61) })] });
  assert.equal(longDose.length, 1, 'dose length is the only clinical limit');
});

test('status follows the end date, and a manual finish stays done', () => {
  assert.equal(treatmentStatus(treatment({ endDate: '2026-12-12' }), '2026-12-05'), 'active');
  assert.equal(treatmentStatus(treatment({ endDate: '2026-12-12' }), '2026-12-13'), 'done');
  assert.equal(treatmentStatus(treatment({ endDate: '2026-12-12' }), '2026-12-12'), 'active', 'the last day counts');
  assert.equal(treatmentStatus(treatment({ endDate: null, durationDays: 10 }), '2026-12-13'), 'done');
  assert.equal(treatmentStatus(treatment({ status: 'done', endDate: null }), '2026-01-01'), 'done');
  assert.equal(treatmentStatus(treatment({ endDate: null }), '2030-01-01'), 'active', 'no end means ongoing');
  assert.equal(treatmentEnd(treatment({ endDate: null, durationDays: 10 })), '2026-12-12');
});

test('the one-line summary reads fr and en, with "until" only while active', () => {
  setLocale('fr');
  assert.equal(treatmentSummary(treatment(), '2026-12-05'), 'Antibiotique · 0,5 ml · 2 fois par jour · jusqu’au 12 déc.');
  assert.equal(treatmentSummary(treatment(), '2026-12-20'), 'Antibiotique · 0,5 ml · 2 fois par jour · terminé le 12 déc.');
  setLocale('en');
  assert.equal(treatmentSummary(treatment(), '2026-12-05'), 'Antibiotique · 0,5 ml · 2 fois par jour · until 12 Dec');
  setLocale('fr');
});

test('since: days, weeks, months, today, future and one year back', () => {
  setLocale('fr');
  assert.equal(sinceLabel('2026-11-24', '2026-11-29'), 'depuis 6 jours');
  assert.equal(sinceLabel('2026-11-01', '2026-11-21'), 'depuis 3 semaines');
  assert.equal(sinceLabel('2026-01-01', '2026-04-02'), 'depuis 3 mois');
  assert.equal(sinceLabel('2026-11-29', '2026-11-29'), 'depuis aujourd’hui');
  assert.equal(sinceLabel('2026-11-30', '2026-11-29'), 'dans 1 jour');
  assert.equal(sinceLabel('2025-01-01', '2026-11-29'), 'depuis le 1 janv.');
  assert.equal(sinceLabel('nope', '2026-11-29'), null);
  assert.equal(durationLabel(1), '1 jour');
  assert.equal(durationLabel(2), '2 jours');
  setLocale('en');
  assert.equal(sinceLabel('2026-11-29', '2026-11-29'), 'since today');
  assert.equal(sinceLabel('2026-11-30', '2026-11-29'), 'in 1 day');
  assert.equal(durationLabel(1), '1 day');
  assert.equal(durationLabel(3), '3 days');
  setLocale('fr');
});

test('a closed span reads "du … au … · N jours" and never a NaN', () => {
  setLocale('fr');
  assert.equal(spanDays('2026-11-12', '2026-11-20'), 8);
  assert.equal(spanLabel('2026-11-12', '2026-11-20'), 'du 12 nov. au 20 nov. · 8 jours');
  assert.equal(spanLabel('2026-12-02', '2026-12-12'), 'du 2 déc. au 12 déc. · 10 jours');
  assert.equal(spanLabel('2026-12-02', '2026-12-02'), 'du 2 déc. au 2 déc. · 1 jour');
  assert.equal(spanLabel('bad', '2026-12-12'), null);
  const timing = concernTiming({ status: 'resolved', startDate: '2026-11-12', resolvedAt: '2026-11-20T10:00:00.000Z' }, '2026-11-30');
  assert.equal(timing.label, 'du 12 nov. au 20 nov. · 8 jours');
  assert.equal(concernTiming({ status: 'open', startDate: '2026-11-24' }, '2026-11-29').label, 'depuis 6 jours');
});

test('treatment timing: day 4 of 10, 7 days left, then the finished span', () => {
  setLocale('fr');
  const active = treatmentTiming(treatment(), '2026-12-05');
  assert.equal(active.state, 'active');
  assert.equal(active.since, 'depuis 4 jours');
  assert.equal(active.day, 4);
  assert.equal(active.total, 10);
  assert.equal(active.remaining, 6);
  assert.equal(active.remainingLabel, 'il reste 6 jours');
  const done = treatmentTiming(treatment(), '2026-12-20');
  assert.equal(done.state, 'done');
  assert.equal(done.span, 'du 2 déc. au 12 déc. · 10 jours');
  assert.equal(treatmentTiming(treatment({ endDate: null }), '2026-12-05').day, null);
  assert.equal(treatmentRecap({ startDate: '2026-12-02', durationDays: 10 }), 'Pendant 10 jours, jusqu’au 12 déc.');
  assert.equal(treatmentRecap({ startDate: '2026-12-02', endDate: '2026-12-12' }), 'Jusqu’au 12 déc.');
  assert.equal(treatmentRecap({ startDate: '2026-12-02' }), 'Sans date de fin');
});

test('a finished treatment hides its care reminder, and nothing else', () => {
  const rows = [
    { task: { id: 'a', treatmentId: 'x1' } },
    { task: { id: 'b' } },
    { task: { id: 'c', treatmentId: 'x2' } },
  ];
  const treatments = [
    treatment({ id: 'x1', endDate: '2026-12-01' }),
    treatment({ id: 'x2', endDate: '2026-12-31' }),
  ];
  const visible = dropDoneTreatmentRows(rows, treatments, '2026-12-05');
  assert.deepEqual(visible.map((r) => r.task.id), ['b', 'c']);
  assert.equal(dropDoneTreatmentRows(rows, treatments, '2026-11-30').length, 3, 'still running before its end');
});

test('the treatment sheet never asks for a Chon, and prefills no dose', () => {
  setLocale('fr');
  const html = treatmentFormHTML(PIG, [{ id: 's-0001', title: 'Nez qui coule' }], null, 's-0001');
  assert.doesNotMatch(html, /class="pig-checks"/);
  assert.doesNotMatch(html, /type="radio" name="pigId"/);
  assert.match(html, /<input type="hidden" name="pigId" value="pig-ophelia">/);
  assert.match(html, /Ophélia/);
  assert.match(html, /<option value="s-0001" selected>Nez qui coule<\/option>/);
  assert.match(html, /name="dose"[^>]*value=""/, 'empty dose field');
  assert.doesNotMatch(html, /name="dose"[^>]*value="0,5 ml"/, 'no dose prefilled');
  assert.match(html, /name="startDate"[^>]*value="\d{4}-\d{2}-\d{2}"/);
  assert.match(html, /Me le rappeler/);
  assert.match(html, /id="treat-recap"/);
});

test('the treatment sheet can stand alone (no concern) and edits keep the record', () => {
  setLocale('fr');
  const html = treatmentFormHTML(PIG, [], treatment({ symptomId: null }), '');
  assert.match(html, /<option value="">Aucun souci en particulier<\/option>/);
  assert.match(html, /value="Antibiotique"/);
  assert.match(html, /data-action="delete-treatment"/);
});

test('one add button on the concern screen, and one on the Soucis tab', () => {
  const photos = read('js', 'views', 'photos.js');
  const pig = read('js', 'views', 'pig.js');
  const count = (src, action) => (src.match(new RegExp(`data-action="${action}"`, 'g')) || []).length;
  assert.equal(count(photos, 'open-treatment-form'), 1, 'a single treatment button, bottom of the sheet');
  assert.equal(count(pig, 'open-symptom-form'), 1, 'a single concern button');
  assert.doesNotMatch(pig, /class="notice"/);
});

test('a vet visit can be attached to a concern, but never has to be', () => {
  setLocale('fr');
  const concerns = [{ id: 's-0001', title: 'Nez qui coule', pigId: PIG.id }];
  const html = visitFormHTML(PIG.id, [PIG], null, true, concerns);
  assert.match(html, /id="visit-concern" name="symptomId"/);
  assert.match(html, /<option value="">Aucun souci<\/option>/);
  assert.match(html, /<option value="s-0001"/);
  const visit = { id: 'v-0001', pigId: PIG.id, date: '2026-12-01', reason: 'Contrôle', symptomId: 's-0001' };
  assert.match(visitFormHTML(PIG.id, [PIG], visit, false, concerns), /<option value="s-0001" selected>/);
  const alone = visitFormHTML(PIG.id, [PIG], { ...visit, symptomId: null }, false, concerns);
  assert.match(alone, /<option value="">Aucun souci<\/option>/);
});

test('the app version ships the v3 schema and the treatments store', () => {
  /* A floor, not an exact value: later scopes add stores (v4 appointments)
     without ever removing the treatments one. */
  const db = read('js', 'db.js');
  const version = Number((db.match(/export const DB_VERSION = (\d+);/) || [])[1]);
  assert.ok(version >= 3, `DB_VERSION is ${version}, expected at least 3`);
  assert.match(db, /treatments: \{ keyPath: 'id', indexes: \[\['pigId'\], \['symptomId'\]\] \}/);
  assert.match(db, /dropDoneTreatmentRows/);
  const backup = read('js', 'backup.js');
  /* The export now names the live schema instead of a hard-coded number. */
  assert.match(backup, /version: DB_VERSION/);
  assert.match(backup, /migrateSnapshotToV4/);
});

test('an export/import round trip keeps every treatment field', () => {
  const original = migrateSnapshotToV3({
    pigs: [PIG], weights: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [],
    treatments: [treatment({ notes: 'donné à la seringue', remind: true, taskId: 'task-0001', perDay: 2 })],
  });
  const round = migrateSnapshotToV3(JSON.parse(JSON.stringify(original)));
  assert.deepEqual(round.treatments, original.treatments);
  assert.equal(round.treatments[0].notes, 'donné à la seringue');
  assert.equal(round.treatments[0].remind, true);
  assert.equal(normalizeTreatment({ name: 'X', status: 'done' }).status, 'done');
});