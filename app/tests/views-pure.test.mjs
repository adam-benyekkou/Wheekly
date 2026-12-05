/* Wheekly — the pure parts of the main views, driven for real: the Chons list
   and Home's backup reminder. No DOM is rendered; the markup and the numbers
   are read from the returned strings. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db } = await import('../js/db.js');
const { viewPigs } = await import('../js/views/pigs.js');
const { backupDue, daysSinceBackup, backupSnoozed, lastExportISO } = await import('../js/views/home.js');
const { todayISO } = await import('../js/model.js');
const { setLocale } = await import('../js/i18n/index.js');

/* A local day N days back, as Wheekly stores it. */
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('the Chons list shows one row per Chon, escaped, with its last weight', async () => {
  setLocale('fr');
  await db.clear('pigs');
  await db.clear('weights');
  await db.putMany('pigs', [
    { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', birthdate: null, createdAt: '2023-01-01T00:00:00.000Z' },
    { id: 'pig-00000002', name: 'Nyx "la" <b>vive</b>', photo: null, notes: '', birthdate: null, createdAt: '2023-01-02T00:00:00.000Z' },
  ]);
  await db.put('weights', { id: 'w-1', pigId: 'pig-00000001', grams: 980, at: daysAgo(2), createdAt: '2026-01-01T00:00:00.000Z' });
  const html = await viewPigs();
  assert.equal((html.match(/class="pig-row"/g) || []).length, 2);
  assert.ok(html.includes('Morticia'));
  assert.ok(html.includes('&quot;la&quot; &lt;b&gt;vive&lt;/b&gt;'), 'a hostile name stays text');
  assert.ok(!html.includes('<b>vive</b>'));
  assert.ok(html.includes('980'), 'the last weight is printed');
  assert.ok(html.includes('2 Chons'), 'the count is announced');
});

test('the Chons list falls back to its calm empty state', async () => {
  setLocale('fr');
  await db.clear('pigs');
  await db.clear('weights');
  const html = await viewPigs();
  assert.equal((html.match(/class="pig-row"/g) || []).length, 0);
  assert.match(html, /class="empty"/);
  assert.match(html, /data-action="open-pig-form"/);
});

test('the backup reminder follows the saved dates, never the UTC day (C11)', () => {
  setLocale('fr');
  localStorage.clear();
  const young = [{ id: 'pig-1', name: 'A', createdAt: new Date().toISOString() }];
  assert.equal(lastExportISO(), '');
  assert.equal(daysSinceBackup(young), 0, 'a Chon added today owes nothing yet');
  assert.equal(backupDue(young), false);
  assert.equal(backupDue([]), false, 'no Chon, no reminder');

  localStorage.setItem('wheekly.lastExport', daysAgo(31));
  assert.equal(lastExportISO(), daysAgo(31));
  assert.equal(daysSinceBackup(young), 31);
  assert.equal(backupDue(young), true, '31 days without a backup asks once');

  localStorage.setItem('wheekly.lastExport', daysAgo(3));
  assert.equal(backupDue(young), false, 'a recent export is enough');

  /* A snooze hides the line for two weeks, then the reminder comes back. */
  localStorage.setItem('wheekly.lastExport', daysAgo(31));
  localStorage.setItem('wheekly.backupSnooze', daysAgo(2));
  assert.equal(backupSnoozed(), true);
  assert.equal(backupDue(young), false);
  localStorage.setItem('wheekly.backupSnooze', daysAgo(14));
  assert.equal(backupSnoozed(), false);
  assert.equal(backupDue(young), true);

  /* A Chon created long ago, never backed up, is due too. */
  localStorage.clear();
  const old = [{ id: 'pig-1', name: 'A', createdAt: `${daysAgo(40)}T09:00:00.000Z` }];
  assert.equal(daysSinceBackup(old), 40);
  assert.equal(backupDue(old), true);
  assert.equal(todayISO().length, 10);
});

const { viewPig } = await import('../js/views/pig.js');
const { viewSettings } = await import('../js/views/settings.js');
const { APP_VERSION } = await import('../js/version.js');

test('the Chon page shows its name, its notes and its four tabs', async () => {
  setLocale('fr');
  globalThis.location = { hash: '#/pig/pig-00000001' };
  await db.clear('pigs');
  await db.put('pigs', {
    id: 'pig-00000001', name: 'Nyx "la" <b>vive</b>', photo: null,
    notes: 'Une note <script>alert(1)</script>', birthdate: '2023-04-01',
    createdAt: '2023-01-01T00:00:00.000Z',
  });
  const html = await viewPig('pig-00000001');
  assert.ok(html.includes('&quot;la&quot; &lt;b&gt;vive&lt;/b&gt;'), 'the name stays text');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the note stays text');
  assert.ok(!html.includes('<script>alert(1)</script>'), 'no injected script');
  assert.equal((html.match(/role="tab"/g) || []).length, 4, 'the four tabs are there');
});

test('an unknown Chon shows the way back, never a crash', async () => {
  setLocale('fr');
  const html = await viewPig('pig-gone');
  assert.match(html, /href="#\/pigs"/);
  assert.match(html, /class="empty/);
});

test('Settings render the version, the language and the backup row', async () => {
  setLocale('fr');
  globalThis.location = { hash: '#/settings' };
  const html = await viewSettings();
  assert.ok(html.includes(APP_VERSION), 'the version the person can quote');
  assert.match(html, /data-action="pick-import"/);
  assert.match(html, /data-action="export-backup"/);
  assert.match(html, /data-action="export-calendar"/);
  assert.ok(html.includes('Français'), 'the language row is there');
});
