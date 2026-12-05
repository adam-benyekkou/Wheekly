/* Wheekly — the Home screen must not scan every weigh-in on each navigation
   (P2/P3). A cached recent summary (last weigh-in + everything within 30 days)
   is rebuilt in the background after a weight write; older points are never
   needed by Home's summary or its 7–14 day alert. */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/' };

const { db, recentWeightsByPig, weightsByPig } = await import('../js/db.js');

const STORES = ['pigs', 'weights'];
const stamp = '2026-12-01T00:00:00.000Z';
beforeEach(async () => { for (const n of STORES) await db.clear(n); });

const w = (id, pigId, at, grams) => ({ id, pigId, grams, at, createdAt: `${at}T08:00:00.000Z` });

test('the recent summary keeps the last weigh-in and the 30-day window', async () => {
  await db.putMany('weights', [
    w('w1', 'pig-a', '2026-01-01', 700),
    w('w2', 'pig-a', '2026-10-01', 800),
    w('w3', 'pig-a', '2026-11-20', 820),
    w('w4', 'pig-a', '2026-12-01', 810),
    w('w5', 'pig-b', '2025-01-01', 900),
  ]);
  const map = await recentWeightsByPig();
  assert.deepEqual(map.get('pig-a').map((p) => p.id), ['w3', 'w4']);
  assert.deepEqual(map.get('pig-b').map((p) => p.id), ['w5']);
  /* The full history is still available for the charts. */
  assert.equal((await weightsByPig()).get('pig-a').length, 4);
});

test('a warm summary is memory only, and a write invalidates it', async () => {
  await db.putMany('weights', [w('w1', 'pig-a', '2026-12-01', 810)]);
  await new Promise((r) => setTimeout(r, 30));
  let reads = 0;
  const realAll = db.all;
  db.all = (...args) => { if (args[0] === 'weights') reads += 1; return realAll(...args); };
  const first = await recentWeightsByPig();
  const second = await recentWeightsByPig();
  assert.equal(first, second);
  assert.equal(reads, 0, 'the first call was already warm from the background rebuild');
  await db.put('weights', w('w2', 'pig-a', '2026-12-02', 815));
  /* The write marks the summary stale and rebuilds it off the critical path. */
  await new Promise((r) => setTimeout(r, 30));
  const third = await recentWeightsByPig();
  assert.deepEqual(third.get('pig-a').map((p) => p.id), ['w1', 'w2']);
  db.all = realAll;
});
