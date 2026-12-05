/* Wheekly — a failed database open must not poison the tab (C7). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';

installEnv();

let calls = 0;
const fakeIdb = { close() {}, onversionchange: null, onclose: null };
globalThis.indexedDB = {
  open() {
    calls += 1;
    const req = { error: null, result: null };
    queueMicrotask(() => {
      if (calls === 1) {
        req.error = new Error('open blocked');
        if (req.onerror) req.onerror();
      } else {
        req.result = fakeIdb;
        if (req.onsuccess) req.onsuccess();
      }
    });
    return req;
  },
};

const { dbOpen } = await import('../js/db.js');

test('dbOpen rejects once, then succeeds on retry instead of replaying the failure', async () => {
  await assert.rejects(dbOpen(), /open blocked/);
  const idb = await dbOpen();
  assert.equal(idb, fakeIdb);
  assert.equal(calls, 2, 'the second call must reopen, not reuse the rejected promise');
});
