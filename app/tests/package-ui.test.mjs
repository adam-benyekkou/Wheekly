/* Wheekly — the package gestures at the edge: one primary button, the share
   that only counts when it happened, and the reminder pointing at it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');

const { db } = await import('../js/db.js');
const { exportPackage } = await import('../js/backup.js');
const { viewSettings } = await import('../js/views/settings.js');
const { stampDay } = await import('../js/model.js');
const { t, setLocale } = await import('../js/i18n/index.js');

await db.put('pigs', {
  id: '11111111-1111-4111-8111-111111111111', name: 'Moka', notes: '', birthdate: null,
  photo: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }), createdAt: '2026-01-01T10:00:00.000Z',
});
await db.put('photos', {
  id: '22222222-2222-4222-8222-222222222222', symptomId: '33333333-3333-4333-8333-333333333333',
  takenAt: '2026-11-10', note: '', blob: new Blob([new Uint8Array([4, 5, 6])], { type: 'image/jpeg' }),
  createdAt: '2026-11-10T08:00:00.000Z',
});

function setShare(impl) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { language: 'fr-FR', languages: ['fr-FR'], canShare: () => true, share: impl },
    configurable: true,
  });
}


/* The app now defaults to English; these assertions are about the French UI. */
setLocale('fr');
test('a shared package stamps the export day and reports the outcome', async () => {
  setShare(async () => {});
  localStorage.removeItem('wheekly.lastExport');
  assert.equal(await exportPackage(), 'shared');
  assert.equal(localStorage.getItem('wheekly.lastExport'), stampDay());
  assert.equal(await exportPackage(), 'shared');
});

test('a cancelled share is not an error and does not stamp the day', async () => {
  const abort = new Error('cancelled');
  abort.name = 'AbortError';
  setShare(async () => { throw abort; });
  localStorage.setItem('wheekly.lastExport', '2026-01-01');
  await exportPackage();
  assert.equal(localStorage.getItem('wheekly.lastExport'), '2026-01-01', 'the reminder must still come back');
});

test('the Settings card has one package button and a discreet JSON action', async () => {
  const html = await viewSettings();
  assert.match(html, /data-action="export-package"/);
  assert.match(html, /Exporter un paquet/);
  assert.match(html, /data-action="export-backup"/);
  assert.match(html, /Exporter en JSON simple/);
  /* The primary button is a `.btn` (48 px), never a `.sm`. */
  const primary = html.match(/<button class="([^"]*)" data-action="export-package"/);
  assert.ok(primary);
  assert.ok(!/\bsm\b/.test(primary[1]), primary[1]);
  assert.match(html, /Dernier paquet/);
  /* The line updates in place after an export: no scroll jump. */
  assert.match(html, /id="backup-last-export"/);
});

test('the import field accepts a zip as well as a json file', () => {
  const html = readFileSync(join(appDir, 'index.html'), 'utf8');
  const input = html.match(/<input id="import-file"[^>]*>/)[0];
  assert.match(input, /accept="[^"]*\.zip/);
  assert.match(input, /accept="[^"]*\.json/);
});

test('Home sends the 30-day reminder to the package button', () => {
  const source = readFileSync(join(appDir, 'js/views/home.js'), 'utf8');
  const nudge = source.slice(source.indexOf('function backupNudge'), source.indexOf('function firstWeighNudge'));
  assert.match(nudge, /data-action="export-package"/);
  assert.doesNotMatch(nudge, /data-action="export-backup"/);
});

test('the ready toast counts photos in both languages', () => {
  setLocale('fr');
  assert.equal(t('toast.package_ready', { n: 12 }), 'Paquet prêt\u202f· 12 photos');
  assert.equal(t('toast.package_ready', { n: 1 }), 'Paquet prêt\u202f· 1 photo');
  setLocale('en');
  assert.equal(t('toast.package_ready', { n: 12 }), 'Package ready · 12 photos');
  assert.equal(t('toast.package_ready', { n: 1 }), 'Package ready · 1 photo');
  setLocale('fr');
});

test('French copy keeps the capital Chon and never turns medical', () => {
  const fr = readFileSync(join(appDir, 'js/i18n/dict.js'), 'utf8');
  const block = fr.slice(fr.indexOf("'settings.export_package'"), fr.indexOf("'settings.money'"));
  assert.match(block, /paquet/);
  assert.doesNotMatch(block, /\bmédical\b/i);
  const note = readFileSync(join(appDir, 'js/package.js'), 'utf8');
  assert.match(note, /Chons/);
});
