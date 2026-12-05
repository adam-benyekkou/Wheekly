/* Wheekly — undo must target the last action, not the latest date (C5). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { latestLog } from '../js/model.js';

const log = (id, date, createdAt) => ({ id, taskId: 'task-0001', pigId: null, date, createdAt });

test('latestLog removes a back-dated check-in, not today’s tick', () => {
  const today = log('l1', '2026-12-05', '2026-12-05T10:00:00.000Z');
  const backdated = log('l2', '2026-11-20', '2026-12-05T10:05:00.000Z');
  assert.equal(latestLog([today, backdated]).id, 'l2');
  assert.equal(latestLog([backdated, today]).id, 'l2');
});

test('latestLog falls back to the care date when createdAt is identical', () => {
  const a = log('a', '2026-11-01', '2026-12-05T10:00:00.000Z');
  const b = log('b', '2026-12-01', '2026-12-05T10:00:00.000Z');
  assert.equal(latestLog([a, b]).id, 'b');
});

test('latestLog ignores missing rows and returns null on an empty list', () => {
  assert.equal(latestLog([]), null);
  assert.equal(latestLog(null), null);
  assert.equal(latestLog([null, log('only', '2026-12-01', '2026-12-01T10:00:00.000Z')]).id, 'only');
});
