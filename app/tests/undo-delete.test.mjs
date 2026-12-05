/* Wheekly — deleting a Chon, a concern, a treatment, an appointment or a visit
   can be undone for ten seconds: one snapshot taken before the write, restored
   in ONE transaction, byte-identical. Any later write or screen change drops
   the offer; a failed restore leaves the database exactly as it was. */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/pigs' };

const { db } = await import('../js/db.js');
const actions = await import('../js/actions.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-12-01T00:00:00.000Z';
beforeEach(async () => {
  actions.cancelPendingUndo();
  for (const name of STORES) await db.clear(name);
});

async function dump() {
  const out = {};
  for (const name of STORES) {
    const rows = await db.all(name);
    out[name] = rows.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  return JSON.stringify(out);
}

const pig = (id, name) => ({ id, name, photo: null, notes: 'n', birthdate: '2023-01-01', createdAt: stamp });
const task = (id, pigIds, concernId = null, archivedAt = null) => ({
  id, name: id, icon: 'heart', every: { n: 1, unit: 'week' }, scope: 'pigs', pigIds,
  startDate: '2026-01-01', paused: false, archivedAt, createdAt: stamp,
  ...(concernId ? { concernId } : {}),
});

async function seedRich() {
  await db.putMany('pigs', [pig('pig-00000001', 'Morticia'), pig('pig-00000002', 'Ophélia')]);
  await db.putMany('weights', [
    { id: 'wei-00000001', pigId: 'pig-00000001', grams: 910, at: '2026-11-01', createdAt: stamp },
    { id: 'wei-00000002', pigId: 'pig-00000002', grams: 800, at: '2026-11-01', createdAt: stamp },
  ]);
  await db.putMany('tasks', [
    task('task-shared1', ['pig-00000001', 'pig-00000002'], 'sym-00000001'),
    task('task-alone01', ['pig-00000001'], 'sym-00000001'),
    task('task-other01', ['pig-00000002'], 'sym-00000002', '2026-06-01T00:00:00.000Z'),
  ]);
  await db.putMany('symptoms', [
    { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: '2026-11-01', date: '2026-11-01', notes: '', resolvedAt: null, createdAt: stamp },
    { id: 'sym-00000002', pigId: 'pig-00000002', title: 'Peau', status: 'open', startDate: '2026-11-01', date: '2026-11-01', notes: '', resolvedAt: null, createdAt: stamp },
  ]);
  await db.putMany('photos', [{ id: 'pho-00000001', symptomId: 'sym-00000001', takenAt: '2026-11-02', note: 'x', blob: new Blob(['abc'], { type: 'image/jpeg' }), createdAt: stamp }]);
  await db.putMany('logs', [{ id: 'log-00000001', taskId: 'task-alone01', pigId: 'pig-00000001', date: '2026-11-03', createdAt: stamp }]);
  await db.putMany('visits', [{ id: 'vis-00000001', pigId: 'pig-00000001', date: '2026-11-04', reason: 'Contrôle', treatment: '', symptomId: 'sym-00000001', cost: 40, invoice: null, createdAt: stamp }]);
  await db.putMany('treatments', [{ id: 'tre-00000001', pigId: 'pig-00000001', symptomId: 'sym-00000001', name: 'Vit C', dose: '', form: '', frequency: '', perDay: null, startDate: '2026-11-01', endDate: null, durationDays: null, status: 'active', notes: '', remind: false, taskId: 'task-alone01', createdAt: stamp }]);
  await db.putMany('appointments', [
    { id: 'app-00000001', pigId: 'pig-00000001', title: 'Vaccin', status: 'open', date: '2026-12-20', time: null, place: '', notes: '', concernId: 'sym-00000001', visitId: null, createdAt: stamp, doneAt: null },
    { id: 'app-00000002', pigId: 'pig-00000002', title: 'Ongles', status: 'open', date: null, time: null, place: '', notes: '', concernId: 'sym-00000001', visitId: null, createdAt: stamp, doneAt: null },
  ]);
}

test('deleting a Chon and undoing restores an identical dump (one transaction)', async () => {
  await seedRich();
  const before = await dump();
  await actions.removePig('pig-00000001');
  assert.notEqual(await dump(), before);
  const ok = await actions.runPendingUndo();
  assert.equal(ok, true);
  assert.equal(await dump(), before);
});

test('a write after the deletion drops the offer: undo is no longer proposed', async () => {
  await seedRich();
  await actions.removePig('pig-00000001');
  const deleted = await dump();
  await db.put('pigs', pig('pig-00000003', 'Nyx'));
  assert.equal(await actions.runPendingUndo(), false);
  const now = await dump();
  assert.notEqual(now, deleted); // only the new pig was added
  assert.equal(JSON.parse(now).pigs.length, 2);
});

test('a failed restore is atomic: nothing comes back half-way', async () => {
  await seedRich();
  await actions.removePig('pig-00000001');
  const deleted = await dump();
  fake._failPutAt(2);
  const ok = await actions.runPendingUndo();
  fake._resetPuts();
  assert.equal(ok, false);
  assert.equal(await dump(), deleted);
});

test('a concern, a treatment, an appointment and a visit each undo exactly', async () => {
  await seedRich();
  for (const [remove, id] of [
    [actions.removeSymptom, 'sym-00000001'],
    [actions.removeTreatment, 'tre-00000001'],
    [actions.removeAppointment, 'app-00000001'],
    [actions.removeVisit, 'vis-00000001'],
  ]) {
    await seedRich();
    const before = await dump();
    await remove(id);
    assert.notEqual(await dump(), before);
    assert.equal(await actions.runPendingUndo(), true);
    assert.equal(await dump(), before);
  }
});
