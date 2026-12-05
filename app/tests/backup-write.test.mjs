/* Wheekly — the atomic restore itself: one transaction, real rollback. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db } = await import('../js/db.js');
const { writeSnapshot } = await import('../js/backup.js');

const pig = (id, name) => ({ id, name, notes: '', birthdate: null, photo: null, createdAt: '2026-01-01T00:00:00.000Z' });

test('writeSnapshot replaces every store in one commit', async () => {
  await db.put('pigs', pig('pig-old0001', 'Ancien'));
  await writeSnapshot({ pigs: [pig('pig-new0001', 'Nouveau')], tasks: [], logs: [] });
  const rows = await db.all('pigs');
  assert.deepEqual(rows.map((r) => r.id), ['pig-new0001']);
});

test('a failing put rolls the whole restore back: nothing changed', async () => {
  await writeSnapshot({ pigs: [pig('pig-keep001', 'Gardé')], tasks: [], logs: [] });
  fake._failPutAt(2);
  await assert.rejects(writeSnapshot({
    pigs: [pig('pig-next001', 'Premier'), pig('pig-next002', 'Second')], tasks: [], logs: [],
  }));
  const rows = await db.all('pigs');
  assert.deepEqual(rows.map((r) => r.id), ['pig-keep001'], 'the previous log must survive the abort');
  fake._resetPuts();
});
