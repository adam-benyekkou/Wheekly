/* Wheekly — actions that lose or duplicate data, driven through a real
   in-memory store: undo target, group check-in atomicity, default seeds. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db } = await import('../js/db.js');
const actions = await import('../js/actions.js');
const { defaultTasks } = await import('../js/db.js');

const log = (id, date, createdAt, taskId = 'task-00000001', pigId = 'pig-00000001') => ({ id, taskId, pigId, date, createdAt });

test('undoLast removes the back-dated check-in, not today’s tick (C5)', async () => {
  await db.putMany('logs', [
    log('log-today001', '2026-12-05', '2026-12-05T10:00:00.000Z'),
    log('log-back0001', '2026-11-20', '2026-12-05T10:05:00.000Z'),
  ]);
  await actions.undoLast('task-00000001', 'pig-00000001');
  const left = (await db.all('logs')).map((l) => l.id);
  assert.deepEqual(left, ['log-today001']);
});

test('completeCareGroup writes every Chon’s tick in one transaction', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'A', notes: '', createdAt: '2026-01-01T00:00:00.000Z' });
  await db.put('pigs', { id: 'pig-00000002', name: 'B', notes: '', createdAt: '2026-01-01T00:00:00.000Z' });
  await db.put('tasks', {
    id: 'task-00000002', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' },
    scope: 'pigs', pigIds: ['pig-00000001', 'pig-00000002'], startDate: '2026-01-01',
    paused: false, archivedAt: null, createdAt: '2026-01-01T00:00:00.000Z',
  });
  await actions.completeCareGroup('task-00000002');
  const logs = (await db.all('logs')).filter((l) => l.taskId === 'task-00000002');
  assert.equal(logs.length, 2);
});

test('a quota hit inside a group check-in writes nothing (C8)', async () => {
  await db.put('tasks', {
    id: 'task-00000003', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'day' },
    scope: 'pigs', pigIds: ['pig-00000001', 'pig-00000002'], startDate: '2026-01-01',
    paused: false, archivedAt: null, createdAt: '2026-01-01T00:00:00.000Z',
  });
  const before = (await db.all('logs')).filter((l) => l.taskId === 'task-00000003').length;
  fake._failPutAt(2);
  await actions.completeCareGroup('task-00000003');
  fake._resetPuts();
  const after = (await db.all('logs')).filter((l) => l.taskId === 'task-00000003').length;
  assert.equal(before, 0);
  assert.equal(after, 0, 'the transaction must abort, leaving zero ticks');
});

test('defaultTasks seeds the three stable care rows', () => {
  const rows = defaultTasks('2026-12-05T10:00:00.000Z', '2026-12-05');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.nameKey), ['vitamin_c', 'nail_trim', 'cage_clean']);
  assert.equal(rows[2].scope, 'household');
  for (const row of rows) {
    assert.ok(row.id.length >= 8);
    assert.equal(row.startDate, '2026-12-05');
  }
});
