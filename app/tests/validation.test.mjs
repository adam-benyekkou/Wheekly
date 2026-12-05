/* Wheekly — validation tests (backup import integrity) */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidId, isValidISODate, normalizeEvery, validateSnapshot,
  weightGuard, weightDropAlert, migrateV1Snapshot,
} from '../js/model.js';

const ID = '3b36583a-78ef-49ee-bb22-d6a94482ca3d';


/* The app now defaults to English; these assertions are about the French UI. */
import { setLocale } from '../js/i18n/index.js';
setLocale('fr');
test('isValidId accepts uuids and legacy fallbacks, rejects hostile strings', () => {
  assert.equal(isValidId(ID), true);
  assert.equal(isValidId('id-m3k2-abcdefg'), true);
  assert.equal(isValidId('short'), false);
  assert.equal(isValidId('"><img src=x onerror=alert(1)>'), false);
  assert.equal(isValidId(null), false);
  assert.equal(isValidId(42), false);
});

test('isValidISODate rejects impossible dates', () => {
  assert.equal(isValidISODate('2026-11-30'), true);
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(isValidISODate('30/11/2026'), false);
});

test('normalizeEvery clamps and defaults', () => {
  assert.deepEqual(normalizeEvery({ n: '2', unit: 'week' }), { n: 2, unit: 'week' });
  assert.deepEqual(normalizeEvery({ n: 0, unit: 'year' }), { n: 1, unit: 'day' });
  assert.deepEqual(normalizeEvery({ n: 9999, unit: 'month' }), { n: 365, unit: 'month' });
});

const validSnapshot = () => ({
  pigs: [{ id: ID, name: 'Moka', photo: null, birthdate: null, notes: '' }],
  weights: [{ id: 'a'.repeat(8), pigId: ID, grams: 700, at: '2026-11-10' }],
  tasks: [{
    id: 'b'.repeat(8), name: 'Vitamin C', icon: 'pill',
    every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: [ID],
    startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true,
  }],
  logs: [{ id: 'c'.repeat(8), taskId: 'b'.repeat(8), pigId: ID, date: '2026-11-29' }],
  symptoms: [{ id: 'd'.repeat(8), pigId: ID, title: 'Sneeze', status: 'open', startDate: '2026-11-20', date: '2026-11-20' }],
  photos: [],
  visits: [],
});

test('validateSnapshot accepts a well-formed v2 snapshot', () => {
  assert.deepEqual(validateSnapshot(validSnapshot()), []);
});

test('validateSnapshot rejects a pigIds that is not an array (the export bug class)', () => {
  const snap = validSnapshot();
  snap.tasks[0].pigIds = { 0: ID };
  assert.ok(validateSnapshot(snap).some((e) => e.includes('liste de Chons invalide')));
});

test('validateSnapshot rejects hostile ids and bad frequencies', () => {
  const snap = validSnapshot();
  snap.pigs[0].id = '"><script>alert(1)</script>';
  snap.tasks[0].every = { n: 1, unit: 'year' };
  const errors = validateSnapshot(snap);
  assert.ok(errors.some((e) => e.includes('identifiant invalide')));
  assert.ok(errors.some((e) => e.includes('fréquence invalide')));
});

test('migrateV1Snapshot gives every task a real pigIds array', () => {
  const snap = migrateV1Snapshot({
    pigs: [{ id: ID, name: 'Moka', createdAt: '2026-06-01T10:00:00.000Z' }],
    tasks: [{ id: 'b'.repeat(8), name: 'Vitamin C', everyDays: 1, scope: 'pig', createdAt: '2026-06-01T10:00:00.000Z' }],
    logs: [],
    symptoms: [],
    photos: [],
  });
  assert.equal(Array.isArray(snap.tasks[0].pigIds), true);
  assert.deepEqual(snap.tasks[0].pigIds, [ID]);
  assert.deepEqual(snap.tasks[0].every, { n: 1, unit: 'day' });
  assert.equal(snap.tasks[0].startDate, '2026-06-01');
});

test('weightGuard fires only beyond 10 %', () => {
  const pts = [{ grams: 600, at: '2026-11-01' }];
  assert.equal(weightGuard(pts, 650), null);
  assert.ok(weightGuard(pts, 700));
  assert.equal(Math.round(weightGuard(pts, 700).pct), 17);
});

test('weightDropAlert stays inside its documented window', () => {
  const pts = [
    { grams: 800, at: '2026-01-01' },
    { grams: 700, at: '2026-11-20' },
    { grams: 650, at: '2026-11-30' },
  ];
  // Only the 10-day-old reading can be the reference.
  const alert = weightDropAlert(pts);
  assert.equal(alert.from.grams, 700);
  assert.equal(alert.days, 10);
});
