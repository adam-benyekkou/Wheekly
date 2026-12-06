/* Wheekly — Today, rendered for real against the in-memory store.
   Every sentence the screen can produce is asserted from the markup it returns:
   the headline task, the "then" rows, the weight alert, the first-weigh line,
   the calm card, the herd and the backup nudge. No DOM is rendered. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db, invalidateCareCache } = await import('../js/db.js');
const { viewHome } = await import('../js/views/home.js');
const { setLocale } = await import('../js/i18n/index.js');
const { todayISO } = await import('../js/model.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function reset() {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
}

const pig = (id, name, extra = {}) => ({ id, name, photo: null, notes: '', birthdate: null, createdAt: stamp, ...extra });

const task = (id, extra = {}) => ({
  id, name: id, icon: 'heart', every: { n: 1, unit: 'day' }, scope: 'pigs',
  pigIds: [], startDate: daysAgo(40), paused: false, archivedAt: null, createdAt: stamp, ...extra,
});

test('Today names the most pressing task and offers one tap per Chon', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia'), pig('pig-2', 'Ophélia')]);
  /* Never done, anchored 40 days back: overdue, shared by both Chons. */
  await db.put('tasks', task('Vitamine C', { pigIds: ['pig-1', 'pig-2'], every: { n: 1, unit: 'day' } }));
  const html = await viewHome();
  assert.match(html, /<h1 class="next-title">Vitamine C<\/h1>/, 'the headline is the task itself');
  assert.match(html, /data-action="complete-care-group" data-task="Vitamine C"/, 'one gesture for everybody');
  assert.equal((html.match(/class="btn ghost sm hero-pig"/g) || []).length, 2, 'one quick tap per Chon');
  assert.ok(html.includes('Morticia') && html.includes('Ophélia'), 'both Chons are named');
  assert.match(html, /class="late">\d+ jours? de retard\./, 'the delay is spelled out, not a badge');
  assert.match(html, /href="#\/care">Un Chon à la fois<\/a>/, 'the one-at-a-time gesture stays');
});

test('a household task names the household, a per-pig one names its Chon', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia'), pig('pig-2', 'Ophélia')]);
  await db.put('tasks', task('Litière', { scope: 'household', pigIds: [], startDate: daysAgo(60) }));
  await db.put('tasks', task('Griffes', { pigIds: ['pig-2'], startDate: daysAgo(60), every: { n: 1, unit: 'week' } }));
  const html = await viewHome();
  assert.match(html, /<h1 class="next-title">Litière<\/h1>/, 'the household task wins: it is the latest');
  assert.match(html, /class="next-meta">Maison · chaque jour</, 'a household task is the house, not a Chon');
  assert.match(html, /<b>Griffes<\/b><span class="meta">Ophélia · chaque semaine<\/span>/, 'a per-pig task names its own Chon');
});

test('a planned visit and a running multi-dose course ride in "Then"', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia')]);
  await db.put('tasks', task('Vitamine C', { pigIds: ['pig-1'], startDate: daysAgo(30), every: { n: 1, unit: 'week' } }));
  /* An appointment today: one line, never a badge. */
  await db.put('appointments', {
    id: 'appt-1', pigId: 'pig-1', title: 'Contrôle dents', status: 'open', date: todayISO(),
    time: '14:00', place: 'Clinique', notes: '', concernId: null, visitId: null, createdAt: stamp, doneAt: null,
  });
  /* A twice-a-day course with its reminder on, one dose already logged. */
  await db.put('treatments', {
    id: 'tre-1', pigId: 'pig-1', symptomId: null, name: 'Antibiotique', dose: '', form: '', frequency: 'matin et soir',
    perDay: 2, startDate: daysAgo(1), endDate: null, durationDays: 5, status: 'active', notes: '', remind: true,
    taskId: null, doses: [{ date: todayISO(), at: '08:00' }], createdAt: stamp,
  });
  const html = await viewHome();
  assert.match(html, /<b>Rendez-vous · Contrôle dents<\/b>/, 'the planned visit is named on its own line');
  assert.match(html, /href="#\/vet"/, 'and the line opens the Véto screen');
  assert.match(html, /data-action="dose-add" data-treatment="tre-1"/, 'one tap per dose');
  assert.match(html, /data-action="dose-undo" data-treatment="tre-1"/, 'the dose already taken can be undone');
  assert.ok(html.includes('Antibiotique'));
});

test('a real weight drop is announced in one line, once', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia')]);
  await db.putMany('weights', [
    { id: 'w-1', pigId: 'pig-1', grams: 1000, at: daysAgo(12), createdAt: stamp },
    { id: 'w-2', pigId: 'pig-1', grams: 900, at: daysAgo(2), createdAt: stamp },
  ]);
  const html = await viewHome();
  assert.match(html, /class="alert-note"/, 'the drop has its own quiet line');
  assert.match(html, /Morticia pèse 100 g de moins/, 'the lost grams are printed');
  assert.match(html, /href="#\/pig\/pig-1\?tab=weight"/, 'and the line leads to the chart');
  assert.equal((html.match(/class="alert-note"/g) || []).length, 1, 'one line, never a badge per reading');
});

test('a Chon nobody has weighed gets the one first-weigh line', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia'), pig('pig-2', 'Ophélia')]);
  const html = await viewHome();
  assert.match(html, /class="section first-weigh"/, 'the first weigh-in is offered');
  assert.match(html, /href="#\/weigh\?pig=pig-1"/, 'and it goes straight to that Chon');
  assert.match(html, /La première pesée de Morticia/, 'the sentence names the Chon');
  assert.ok(!html.includes('class="card calm-card'), 'no calm card stacked under it');
});

test('a calm Today is the calm card, with no "Then" section at all', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia')]);
  await db.put('weights', { id: 'w-1', pigId: 'pig-1', grams: 980, at: daysAgo(1), createdAt: stamp });
  const html = await viewHome();
  assert.match(html, /class="card calm-card/, 'the calm card is the screen');
  assert.doesNotMatch(html, /class="next-title"/, 'no headline task');
  assert.ok(!html.includes('>Ensuite<'), 'no empty "Then" list');
  assert.match(html, /class="herd"/, 'the herd is still there');
  assert.match(html, /class="pig-card add-chip"/, 'and the way to add a Chon');
});

test('the backup nudge follows the stored dates and stays dismissible', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia')]);
  await db.put('weights', { id: 'w-1', pigId: 'pig-1', grams: 980, at: daysAgo(1), createdAt: stamp });
  localStorage.setItem('wheekly.lastExport', daysAgo(45));
  const html = await viewHome();
  assert.match(html, /class="card backup-nudge/, '45 days without a package asks once');
  assert.match(html, /Dernière sauvegarde il y a 45 jours|il y a 45 jours/, 'the delay is counted from the stored day');
  assert.match(html, /data-action="export-package"/);
  assert.match(html, /data-action="snooze-backup"/);

  localStorage.setItem('wheekly.backupSnooze', daysAgo(1));
  invalidateCareCache();
  assert.doesNotMatch(await viewHome(), /backup-nudge/, 'a snooze hides the line');
});

test('a weigh-in that is due becomes the headline when no care is', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia'), pig('pig-2', 'Ophélia')]);
  await db.put('weights', { id: 'w-1', pigId: 'pig-1', grams: 980, at: daysAgo(20), createdAt: stamp });
  await db.put('weights', { id: 'w-2', pigId: 'pig-2', grams: 1050, at: daysAgo(8), createdAt: stamp });
  const html = await viewHome();
  assert.match(html, /<h1 class="next-title">Peser Morticia<\/h1>/, 'the longest-waiting Chon is proposed first');
  assert.match(html, /href="#\/weigh\?pig=pig-1"/);
  assert.ok(html.includes('Pesé il y a 20 jours'), 'and says how long it has been');
  assert.ok(html.includes('Pesé il y a 8 jours'), 'the other Chon is only a "Then" row');
});

test('no Chon at all hands over to the first-launch screen', async () => {
  setLocale('fr');
  await reset();
  const html = await viewHome();
  assert.match(html, /class="onboarding"/);
  assert.match(html, /data-action="open-pig-form"/);
});

test('a long "Then" list stops at three and says how many are hidden', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [pig('pig-1', 'Morticia'), pig('pig-2', 'Ophélia'), pig('pig-3', 'Nyx')]);
  /* No care is due at all, so every due weigh-in lands in "Then". */
  await db.putMany('weights', [
    { id: 'w-1', pigId: 'pig-1', grams: 980, at: daysAgo(9), createdAt: stamp },
    { id: 'w-2', pigId: 'pig-2', grams: 990, at: daysAgo(8), createdAt: stamp },
    { id: 'w-3', pigId: 'pig-3', grams: 1000, at: daysAgo(7), createdAt: stamp },
  ]);
  const html = await viewHome();
  assert.match(html, /class="next-title"/, 'one Chon takes the headline');
  assert.equal((html.match(/class="row"/g) || []).length, 2, 'the headline Chon is not repeated in the list');
  assert.equal((html.match(/class="more-line tiny muted"/g) || []).length, 0, 'nothing hidden at two rows');

  /* Two more Chons push the list past the three-row budget. */
  await db.putMany('pigs', [pig('pig-4', 'Biscuit'), pig('pig-5', 'Pip')]);
  await db.putMany('weights', [
    { id: 'w-4', pigId: 'pig-4', grams: 1010, at: daysAgo(30), createdAt: stamp },
    { id: 'w-5', pigId: 'pig-5', grams: 1020, at: daysAgo(10), createdAt: stamp },
  ]);
  invalidateCareCache();
  const long = await viewHome();
  assert.match(long, /<h1 class="next-title">Peser Biscuit<\/h1>/, 'the longest wait is still the headline');
  assert.equal((long.match(/class="row"/g) || []).length, 3, 'never more than three rows');
  assert.match(long, /class="more-line tiny muted">\+ 1 de plus dans Soins</, 'the rest is counted, not listed');
});
