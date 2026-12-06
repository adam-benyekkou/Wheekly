/* Wheekly — import hardening (review lot 1, C1–C4).
   Every bug below was reproduced before the fix: duplicate ids silently
   overwrote a row, an orphan task vanished from every screen, several fields
   were accepted unvalidated, and a file written by a newer app was imported
   as if it were this version. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv, backupFile } from './helpers/env.mjs';

installEnv();

const { prepareImport, backupPayload, importBackup, refusalToast } = await import('../js/backup.js');
const { db, DB_VERSION } = await import('../js/db.js');
const { validateSnapshot } = await import('../js/model.js');

const ID = '3b36583a-78ef-49ee-bb22-d6a94482ca3d';
const ID2 = '4c47694b-89f0-4aee-cc33-e7b05593db4e';

const snap = () => ({
  pigs: [{ id: ID, name: 'Moka', photo: null, birthdate: null, notes: '', createdAt: '2026-01-01T10:00:00.000Z' }],
  weights: [],
  tasks: [{
    id: 'b'.repeat(8), name: 'Vitamine C', icon: 'pill',
    every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: [ID],
    startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true,
    createdAt: '2026-01-01T10:00:00.000Z',
  }],
  logs: [],
  symptoms: [],
  photos: [],
  visits: [],
  treatments: [],
  appointments: [],
});

const file = (data, extra = {}) => ({ app: 'wheekly', version: 4, exportedAt: '2026-12-01T10:00:00.000Z', data, ...extra });


/* The app now defaults to English; these assertions are about the French UI. */
import { setLocale, t } from '../js/i18n/index.js';
setLocale('fr');
test('C1: a duplicated id is refused, with a French message naming the store', async () => {
  const data = snap();
  data.pigs.push({ id: ID, name: 'Second', photo: null });
  await assert.rejects(prepareImport(file(data)), (err) => {
    assert.match(err.message, /Chons n° 2/);
    assert.match(err.message, /double/i);
    return true;
  });
});

test('C1: duplicates are checked in every store, not only pigs', async () => {
  const stores = {
    weights: (id) => ({ id, pigId: ID, grams: 700, at: '2026-11-10' }),
    tasks: (id) => ({ ...snap().tasks[0], id }),
    logs: (id) => ({ id, taskId: 'b'.repeat(8), pigId: ID, date: '2026-11-29' }),
    visits: (id) => ({ id, pigId: ID, date: '2026-11-29', reason: 'Contrôle' }),
    symptoms: (id) => ({ id, pigId: ID, title: 'Éternue', status: 'open', startDate: '2026-11-20', date: '2026-11-20' }),
    treatments: (id) => ({ id, pigId: ID, name: 'Vitamine C', startDate: '2026-11-20', status: 'active', doses: [] }),
    appointments: (id) => ({ id, pigId: ID, title: 'Contrôle', status: 'open', date: null, time: null }),
  };
  for (const [name, make] of Object.entries(stores)) {
    const data = snap();
    data[name] = [make('e'.repeat(8)), make('e'.repeat(8))];
    await assert.rejects(prepareImport(file(data)), new RegExp('double', 'i'), `${name} must reject a duplicate id`);
  }
});

test('C2: an orphan task keeps the known Chons and is archived when none is left', async () => {
  const data = snap();
  data.tasks[0].pigIds = ['pig-gone0001'];
  const prepared = await prepareImport(file(data));
  const task = prepared.snapshot.tasks[0];
  assert.deepEqual(task.pigIds, []);
  assert.ok(task.archivedAt, 'an empty pig list must archive the task');
  assert.equal(prepared.repairs.tasks, 1);
  assert.equal(prepared.repairs.archived, 1);
});

test('C2: a partially orphan task keeps the Chon that still exists', async () => {
  const data = snap();
  data.tasks[0].pigIds = [ID, 'pig-gone0001'];
  const prepared = await prepareImport(file(data));
  assert.deepEqual(prepared.snapshot.tasks[0].pigIds, [ID]);
  assert.equal(prepared.snapshot.tasks[0].archivedAt, null);
  assert.equal(prepared.repairs.tasks, 1);
});

test('C2: dangling concern / treatment / visit / appointment links are detached', async () => {
  const data = snap();
  data.tasks[0].concernId = 'c'.repeat(8);
  data.symptoms = [{ id: 'd'.repeat(8), pigId: ID, title: 'Éternue', status: 'open', startDate: '2026-11-20', date: '2026-11-20' }];
  data.treatments = [{ id: 'e'.repeat(8), pigId: ID, symptomId: 'f'.repeat(8), name: 'Vitamine C', startDate: '2026-11-20', status: 'active', doses: [], taskId: '9'.repeat(8) }];
  data.visits = [{ id: 'a'.repeat(8), pigId: ID, date: '2026-11-29', reason: 'Contrôle', symptomId: 'f'.repeat(8) }];
  data.appointments = [{ id: 'b'.repeat(7) + '1', pigId: ID, title: 'Contrôle', status: 'open', date: null, time: null, concernId: 'f'.repeat(8), visitId: '8'.repeat(8) }];
  const prepared = await prepareImport(file(data));
  assert.equal(prepared.snapshot.tasks[0].concernId, null);
  assert.equal(prepared.snapshot.treatments[0].symptomId, null);
  assert.equal(prepared.snapshot.treatments[0].taskId, null);
  assert.equal(prepared.snapshot.visits[0].symptomId, null);
  assert.equal(prepared.snapshot.appointments[0].concernId, null);
  assert.equal(prepared.snapshot.appointments[0].visitId, null);
  assert.equal(prepared.repairs.concerns, 4);
});

test('C3: unvalidated fields are refused instead of corrupting a screen', async () => {
  const cases = [
    (d) => { d.symptoms = [{ id: 'd'.repeat(8), pigId: ID, title: 'Éternue', status: 'open', startDate: '2026-11-20', date: 'n importe quoi' }]; },
    (d) => { d.symptoms = [{ id: 'd'.repeat(8), pigId: ID, title: 'Éternue', status: 'resolved', startDate: '2026-11-20', resolvedAt: 'hier' }]; },
    (d) => { d.tasks[0].archivedAt = 'oui'; },
    (d) => { d.tasks[0].paused = 'non'; },
    (d) => { d.tasks[0].icon = 'skull'; },
    (d) => { d.logs = [{ id: 'c'.repeat(8), taskId: 'b'.repeat(8), pigId: ID, date: '2026-11-29', createdAt: 42 }]; },
    (d) => { d.weights = [{ id: 'c'.repeat(8), pigId: ID, grams: 700, at: '2026-11-10', createdAt: {} }]; },
    (d) => { d.visits = [{ id: 'c'.repeat(8), pigId: ID, date: '2026-11-10', reason: 'Contrôle', createdAt: 7 }]; },
    (d) => { d.treatments = [{ id: 'c'.repeat(8), pigId: ID, name: 'Vitamine C', startDate: '2026-11-10', status: 'active', doses: [], remind: 'yes' }]; },
    (d) => { d.appointments = [{ id: 'c'.repeat(8), pigId: ID, title: 'Contrôle', status: 'open', date: '2026-12-10', time: '25:00' }]; },
    (d) => { d.appointments = [{ id: 'c'.repeat(8), pigId: ID, title: 'Contrôle', status: 'open', date: '2026-12-10', doneAt: 12 }]; },
    (d) => { d.appointments = [{ id: 'c'.repeat(8), pigId: ID, title: 'Contrôle', status: 'later', date: null }]; },
  ];
  for (const [i, mutate] of cases.entries()) {
    const data = snap();
    mutate(data);
    assert.notDeepEqual(validateSnapshot(data), [], `case ${i} must be refused`);
    await assert.rejects(prepareImport(file(data)), `case ${i} must not import`);
  }
});

test('C4: a file written by a newer app is refused; this version is accepted', async () => {
  await assert.rejects(prepareImport(file(snap(), { version: DB_VERSION + 1 })), /plus récente|more recent/i);
  const ok = await prepareImport(file(snap(), { version: DB_VERSION }));
  assert.equal(ok.version, DB_VERSION);
});

test('C4: v1, v2 and v3 files still import', async () => {
  const v1 = { app: 'wheekly', data: { pigs: [{ id: ID, name: 'Moka', createdAt: '2026-06-01T10:00:00.000Z' }], tasks: [], logs: [], symptoms: [], photos: [] } };
  assert.equal((await prepareImport(v1)).version, 1);
  for (const version of [2, 3]) assert.equal((await prepareImport(file(snap(), { version }))).version, version);
});

test('C4: the export payload declares the live DB_VERSION', () => {
  assert.equal(backupPayload({}, null, '2026-12-05T10:00:00.000Z').version, DB_VERSION);
});

test('rollback: a malformed last row stops the import before any transaction', async () => {
  const data = snap();
  data.visits = [{ id: 'a'.repeat(8), pigId: ID, date: '2026-11-29', reason: 'Contrôle', cost: 'douze' }];
  let touched = 0;
  const original = db.transaction;
  db.transaction = async () => { touched += 1; };
  try {
    await importBackup(backupFile(file(data)));
  } finally {
    db.transaction = original;
  }
  assert.equal(touched, 0, 'nothing may be written when the file is damaged');
});

/* The user read “…Rien n’a été modifié.. Rien n’a été modifié.” because the
   toast appended the clause while the key already carried it (3dd9338). Every
   refusal path now goes through refusalToast, which appends it exactly once —
   including for the keys that end with a full stop of their own. */
test('a refused import says “nothing was changed” once, on every path, in both languages', async () => {
  const everyRefusal = (lang) => {
    setLocale(lang);
    const clause = lang === 'fr' ? 'Rien n’a été modifié' : 'Nothing was changed';
    const messages = [
      t('backup.too_new', { version: 99, current: 4 }),
      t('package.future'),
      t('package.future_db'),
      t('backup.not_json'),
      t('zip.truncated'),
      t('zip.not_zip'),
      t('backup.not_wheekly'),
      t('backup.damaged', { errors: 'x' }),
      t('zip.bad_compress', { name: 'a.zip' }),
    ];
    for (const message of messages) {
      const line = refusalToast(message);
      assert.equal((line.match(new RegExp(clause, 'g')) || []).length, 1, `${lang}: ${line}`);
      assert.doesNotMatch(line, /\.\./, `${lang}: doubled period in ${line}`);
      assert.match(line, new RegExp(`${clause}\\.$`), `${lang}: the line ends on the clause — ${line}`);
    }
  };
  everyRefusal('fr');
  setLocale('en');
  const en = refusalToast(t('backup.not_wheekly'));
  assert.match(en, /Nothing was changed\.$/);
  assert.doesNotMatch(en, /\.\./);
  setLocale('fr');
});

test('refusalToast keeps the reason and never double-punctuates a message that ends with a period', () => {
  setLocale('fr');
  assert.equal(refusalToast('Déjà fini.'), 'Déjà fini. Rien n’a été modifié.');
  assert.equal(refusalToast('Pas de point final'), 'Pas de point final. Rien n’a été modifié.');
  /* A message that already carries the clause keeps it once, not twice. */
  assert.equal(refusalToast('Abîmé. Rien n’a été modifié.'), 'Abîmé. Rien n’a été modifié.');
});
