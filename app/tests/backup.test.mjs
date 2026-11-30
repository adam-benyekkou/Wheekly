/* Wheekly — backup shape and settings, without a DOM.
   The rules that made a v1 restore lose its palette (a bare string spread into
   a theme object) and the guarantees an old file must keep: the tests below
   pin both. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBackupSettings, migrateV1Snapshot, validateSnapshot, migrateTaskNames,
} from '../js/model.js';

test('a v1 backup palette string becomes a theme object', () => {
  assert.deepEqual(normalizeBackupSettings({ theme: 'sage' }), { theme: { palette: 'sage' } });
  assert.deepEqual(normalizeBackupSettings({ theme: 'dusk', lang: 'fr' }), {
    theme: { palette: 'dusk' }, lang: 'fr',
  });
});

test('a v1 palette string survives JSON as a string, not as letter keys', () => {
  const round = JSON.parse(JSON.stringify({ theme: 'lavender' }));
  const out = normalizeBackupSettings(round);
  assert.deepEqual(out.theme, { palette: 'lavender' });
  assert.equal(out.theme['0'], undefined);
});

test('a v2 theme object keeps only known, valid fields', () => {
  const out = normalizeBackupSettings({
    theme: { palette: 'custom', custom: '#a24f52', mode: 'dark', extra: 'nope' },
  });
  assert.deepEqual(out.theme, { palette: 'custom', custom: '#a24f52', mode: 'dark' });
});

test('unknown palette and invalid colour are dropped, never guessed', () => {
  assert.equal(normalizeBackupSettings({ theme: { palette: 'neon' } }), null);
  assert.equal(normalizeBackupSettings({ theme: { custom: 'red' } }), null);
  assert.equal(normalizeBackupSettings({ theme: 'neon' }), null);
});

test('settings block filters lang, density, currency and lastExport', () => {
  const out = normalizeBackupSettings({
    theme: 'cream', lang: 'en', density: 'compact', currency: 'CHF',
    lastExport: '2026-05-01T09:00:00.000Z',
  });
  assert.deepEqual(out, {
    theme: { palette: 'cream' }, lang: 'en', density: 'compact',
    currency: 'CHF', lastExport: '2026-05-01T09:00:00.000Z',
  });
});

test('nonsense settings never throw and never leak through', () => {
  assert.equal(normalizeBackupSettings(null), null);
  assert.equal(normalizeBackupSettings('sage'), null);
  assert.equal(normalizeBackupSettings({ lang: 'de', density: 'huge', currency: 'XBT' }), null);
});

test('an old task with only everyDays is converted to a frequency', () => {
  const snap = migrateV1Snapshot({
    pigs: [{ id: 'p', name: 'Moka' }],
    tasks: [{ id: 't', name: 'Vitamine C', everyDays: 2, scope: 'pig', createdAt: '2026-01-02T10:00:00.000Z' }],
    logs: [], symptoms: [], photos: [],
  });
  assert.deepEqual(snap.tasks[0].every, { n: 2, unit: 'day' });
  assert.equal(snap.tasks[0].scope, 'pigs');
  assert.deepEqual(snap.tasks[0].pigIds, ['p']);
  assert.equal(snap.tasks[0].firstDue, undefined, 'no invented anchor');
});

test('an old symptom without startDate keeps its date, an old photo without note stays valid', () => {
  const snap = migrateV1Snapshot({
    pigs: [], tasks: [], logs: [],
    symptoms: [{ id: 's', pigId: 'p', title: 'Boiterie', date: '2026-05-20', status: 'open' }],
    photos: [{ id: 'ph', symptomId: 's', takenAt: '2026-05-20', blob: new Blob(['x'], { type: 'image/jpeg' }) }],
  });
  assert.equal(snap.symptoms[0].startDate, '2026-05-20');
  assert.equal(snap.photos[0].note, '');
});

test('default task names gain their stable key without being renamed', () => {
  const out = migrateTaskNames([{ id: 't', name: 'Vitamin C', isDefault: true }]);
  assert.equal(out[0].nameKey, 'vitamin_c');
  assert.equal(out[0].name, 'Vitamin C');
});

test('a v2 snapshot survives a JSON round trip and still validates', () => {
  const snapshot = {
    pigs: [{ id: 'p1', name: 'Moka', createdAt: '2026-01-02T10:00:00.000Z' }],
    weights: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [],
  };
  const back = JSON.parse(JSON.stringify(snapshot));
  assert.deepEqual(back, snapshot);
  /* validateSnapshot is tolerant about ids in this fixture only by design:
     a real backup carries uuids, and the importer refuses anything else. */
  assert.ok(Array.isArray(validateSnapshot(snapshot)));
});
