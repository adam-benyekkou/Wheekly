/* Wheekly — deleting a Chon or a concern leaves no orphan (C9), and the
   "today" stamp is the phone's local day, never the UTC one (C11). */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';
import { stampDay, todayISO } from '../js/model.js';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/pigs' };

const { db } = await import('../js/db.js');
const actions = await import('../js/actions.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
beforeEach(async () => { for (const name of STORES) await db.clear(name); });

const stamp = '2026-12-01T00:00:00.000Z';
const pig = (id, name) => ({ id, name, photo: null, notes: '', birthdate: null, createdAt: stamp });
const task = (id, pigIds, concernId = null) => ({
  id, name: id, icon: 'heart', every: { n: 1, unit: 'week' }, scope: 'pigs',
  pigIds, startDate: '2026-01-01', paused: false, archivedAt: null, createdAt: stamp,
  ...(concernId ? { concernId } : {}),
});
const symptom = (id, pigId, title) => ({
  id, pigId, title, status: 'open', startDate: '2026-11-01', date: '2026-11-01',
  notes: '', resolvedAt: null, createdAt: stamp,
});

async function snapshot() {
  const out = {};
  for (const name of ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments']) {
    out[name] = await db.all(name);
  }
  return out;
}

test('stampDay is the local calendar day, not the UTC slice (C11)', () => {
  const midnightish = new Date(2026, 11, 5, 0, 30);
  assert.equal(stampDay(midnightish), '2026-12-05');
  assert.equal(stampDay(midnightish), todayISO(midnightish));
  assert.match(stampDay(), /^\d{4}-\d{2}-\d{2}$/);
  /* East of UTC, right after midnight, the UTC day is still yesterday: the
     reminder must not be dated a day back. */
  if (midnightish.getTimezoneOffset() < 0) {
    assert.notEqual(stampDay(midnightish), midnightish.toISOString().slice(0, 10));
  }
});

test('deleting a Chon detaches every link and leaves no orphan (C9)', async () => {
  await db.putMany('pigs', [pig('pig-00000001', 'A'), pig('pig-00000002', 'B')]);
  await db.putMany('symptoms', [symptom('sym-00000001', 'pig-00000001', 'Œil'), symptom('sym-00000002', 'pig-00000002', 'Peau')]);
  await db.putMany('tasks', [
    task('task-shared1', ['pig-00000001', 'pig-00000002'], 'sym-00000001'),
    task('task-alone01', ['pig-00000001'], 'sym-00000001'),
    task('task-other01', ['pig-00000002'], 'sym-00000002'),
  ]);
  await db.putMany('weights', [
    { id: 'w-00000001', pigId: 'pig-00000001', grams: 900, at: '2026-12-01', createdAt: stamp },
    { id: 'w-00000002', pigId: 'pig-00000002', grams: 950, at: '2026-12-01', createdAt: stamp },
  ]);
  await db.putMany('visits', [{ id: 'v-00000001', pigId: 'pig-00000001', date: '2026-12-01', reason: 'Œil', symptomId: 'sym-00000001', cost: 40, createdAt: stamp }]);
  await db.putMany('logs', [
    { id: 'l-00000001', taskId: 'task-shared1', pigId: 'pig-00000001', date: '2026-12-01', createdAt: stamp },
    { id: 'l-00000002', taskId: 'task-shared1', pigId: 'pig-00000002', date: '2026-12-01', createdAt: stamp },
  ]);
  await db.putMany('treatments', [{ id: 'tr-0000001', pigId: 'pig-00000001', symptomId: 'sym-00000001', name: 'Gouttes', startDate: '2026-12-01', status: 'active', remind: false, createdAt: stamp }]);
  await db.putMany('photos', [{ id: 'ph-0000001', symptomId: 'sym-00000001', takenAt: '2026-12-01', note: '', createdAt: stamp }]);
  await db.putMany('appointments', [
    { id: 'ap-0000001', pigId: 'pig-00000001', title: 'Contrôle', status: 'open', date: '2026-12-20', time: null, place: '', notes: '', concernId: 'sym-00000001', visitId: null, createdAt: stamp, doneAt: null },
    { id: 'ap-0000002', pigId: 'pig-00000002', title: 'Vaccin', status: 'open', date: '2026-12-21', time: null, place: '', notes: '', concernId: 'sym-00000001', visitId: null, createdAt: stamp, doneAt: null },
  ]);

  const removed = await actions.removePig('pig-00000001');
  assert.equal(removed.id, 'pig-00000001');
  const all = await snapshot();

  /* Everything that belonged to A is gone, appointments included. */
  for (const name of ['weights', 'visits', 'logs', 'treatments', 'photos', 'appointments']) {
    const left = all[name].filter((r) => r.pigId === 'pig-00000001' || r.symptomId === 'sym-00000001' || r.id === 'ph-0000001' || r.id === 'ap-0000001');
    assert.deepEqual(left, [], `${name} still holds a row of the deleted Chon`);
  }
  assert.deepEqual(all.pigs.map((p) => p.id), ['pig-00000002']);
  assert.equal(all.symptoms.find((s) => s.id === 'sym-00000001'), undefined, 'A’s concern left with A');

  /* Shared task keeps B, loses A and its dead concern; the lone one is archived. */
  const shared = all.tasks.find((x) => x.id === 'task-shared1');
  assert.deepEqual(shared.pigIds, ['pig-00000002']);
  assert.equal(shared.concernId ?? null, null);
  assert.equal(shared.archivedAt, null);
  const alone = all.tasks.find((x) => x.id === 'task-alone01');
  assert.deepEqual(alone.pigIds, []);
  assert.ok(alone.archivedAt, 'a task with no Chon left is archived');
  assert.equal(alone.concernId ?? null, null);

  /* Nothing anywhere still points at A or at one of its concerns. */
  const concernIds = new Set(all.symptoms.map((s) => s.id));
  for (const row of [...all.tasks, ...all.appointments, ...all.treatments, ...all.visits]) {
    if (row.concernId) assert.ok(concernIds.has(row.concernId), `orphan concernId on ${row.id}`);
    if (row.symptomId) assert.ok(concernIds.has(row.symptomId), `orphan symptomId on ${row.id}`);
    if (row.pigId) assert.ok(all.pigs.some((p) => p.id === row.pigId), `orphan pigId on ${row.id}`);
  }
  /* B's own rows are untouched. */
  assert.equal(all.pigs[0].name, 'B');
  assert.ok(all.weights.find((w) => w.id === 'w-00000002'));
  assert.ok(all.appointments.find((a) => a.id === 'ap-0000002'));
});

test('deleting a concern detaches tasks, treatments, visits and appointments (C9)', async () => {
  await db.putMany('pigs', [pig('pig-00000001', 'A'), pig('pig-00000002', 'B')]);
  await db.put('symptoms', symptom('sym-00000001', 'pig-00000001', 'Œil'));
  await db.putMany('tasks', [task('task-linked1', ['pig-00000001'], 'sym-00000001')]);
  await db.putMany('treatments', [{ id: 'tr-0000001', pigId: 'pig-00000001', symptomId: 'sym-00000001', name: 'Gouttes', startDate: '2026-12-01', status: 'active', remind: false, createdAt: stamp }]);
  await db.putMany('visits', [{ id: 'v-00000001', pigId: 'pig-00000001', date: '2026-12-01', reason: 'Œil', symptomId: 'sym-00000001', cost: 40, createdAt: stamp }]);
  await db.putMany('appointments', [{ id: 'ap-0000002', pigId: 'pig-00000002', title: 'Vaccin', status: 'open', date: '2026-12-21', time: null, place: '', notes: '', concernId: 'sym-00000001', visitId: null, createdAt: stamp, doneAt: null }]);
  await db.putMany('photos', [{ id: 'ph-0000001', symptomId: 'sym-00000001', takenAt: '2026-12-01', note: '', createdAt: stamp }]);

  await actions.removeSymptom('sym-00000001');
  const all = await snapshot();
  assert.equal(all.symptoms.length, 0);
  assert.equal(all.photos.length, 0);
  assert.equal(all.tasks[0].concernId ?? null, null);
  assert.equal(all.treatments[0].symptomId ?? null, null);
  assert.equal(all.visits[0].symptomId ?? null, null);
  assert.equal(all.appointments[0].concernId ?? null, null);
  assert.equal(all.appointments[0].notes, '', 'the appointment itself stays');
});
