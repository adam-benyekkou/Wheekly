/* Wheekly — a failed database open must never condemn the session (C7).
   The rejection is not memoised: Retry genuinely reopens, a blocked upgrade
   releases the screen, and a failed migration aborts the upgrade transaction
   so the previous data stays intact. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();

const fake = createFakeIDB();
let mode = 'ok'; // 'ok' | 'error' | 'blocked'
let opens = 0;
globalThis.indexedDB = {
  open(name, version) {
    opens += 1;
    if (mode === 'error') {
      const req = { result: null, error: Object.assign(new Error('open failed'), { name: 'UnknownError' }) };
      queueMicrotask(() => req.onerror && req.onerror());
      return req;
    }
    if (mode === 'blocked') {
      const req = { result: null, error: Object.assign(new Error('blocked'), { name: 'BlockedError' }) };
      queueMicrotask(() => req.onblocked && req.onblocked());
      return req;
    }
    return fake.open(name, version);
  },
};

const mod = await import('../js/db.js?c7');

test('a failed open is not cached: the next call really reopens', async () => {
  mode = 'error';
  const before = opens;
  await assert.rejects(() => mod.dbOpen(), /open failed/);
  assert.equal(opens, before + 1);
  /* Same tick, second try: a fresh open, and it succeeds. */
  mode = 'ok';
  const idb = await mod.dbOpen();
  assert.equal(opens, before + 2);
  assert.ok(idb.objectStoreNames.contains('pigs'));
});

test('two concurrent calls share one open', async () => {
  const [a, b] = await Promise.all([mod.dbOpen(), mod.dbOpen()]);
  assert.equal(a, b);
});

test('an onblocked upgrade rejects, then Retry opens after the other tab left', async () => {
  /* Force a new attempt: the stored connection still exists, so reset first. */
  mod.dbReset();
  mode = 'blocked';
  await assert.rejects(() => mod.dbOpen(), /blocked/);
  mode = 'ok';
  const idb = await mod.dbOpen();
  assert.ok(idb.objectStoreNames.contains('weights'));
});

test('a failing migration aborts the upgrade transaction and never writes', async () => {
  let aborted = false;
  const idb = { objectStoreNames: { contains: () => true } };
  const tx = { abort() { aborted = true; } };
  const boom = new Error('migration failed');
  const migrate = async () => { throw boom; };
  await assert.rejects(() => mod.applyUpgrade(idb, tx, 1, migrate), /migration failed/);
  assert.equal(aborted, true);
});

test('a clean upgrade runs the v1 migration and commits', async () => {
  let aborted = false;
  const idb = { objectStoreNames: { contains: () => false } };
  const tx = { abort() { aborted = true; } };
  let called = null;
  await mod.applyUpgrade(idb, tx, 1, async (...args) => { called = args.length; });
  assert.equal(called, 2);
  assert.equal(aborted, false);
});
