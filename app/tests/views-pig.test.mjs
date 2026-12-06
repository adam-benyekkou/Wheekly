/* Wheekly — one Chon, four tabs, rendered against the in-memory store.
   The weight tab (chart, history, empty state), the care tab (its own rows,
   absent concerns), the photos tab (concerns + standalone treatments) and the
   vet tab (appointments + costs) each produce their own markup, so each one is
   driven here for real instead of being read as source. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db, invalidateCareCache } = await import('../js/db.js');
const { viewPig } = await import('../js/views/pig.js');
const { setLocale } = await import('../js/i18n/index.js');
const { todayISO } = await import('../js/model.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function reset(tab = 'weight') {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
  globalThis.location = { hash: `#/pig/pig-1?tab=${tab}` };
  await db.put('pigs', {
    id: 'pig-1', name: 'Morticia', photo: null, birthdate: '2024-03-01',
    notes: 'Aime les endives <b>beaucoup</b>', createdAt: stamp,
  });
}

test('the weight tab shows the latest number, the chart and the history', async () => {
  setLocale('fr');
  await reset('weight');
  await db.putMany('weights', [
    { id: 'w-1', pigId: 'pig-1', grams: 900, at: daysAgo(20), createdAt: stamp },
    { id: 'w-2', pigId: 'pig-1', grams: 940, at: daysAgo(6), createdAt: stamp },
  ]);
  const html = await viewPig('pig-1');
  assert.match(html, /<h1>Morticia<\/h1>/);
  assert.match(html, /class="pig-notes mt-16">Aime les endives &lt;b&gt;beaucoup&lt;\/b&gt;</, 'notes stay text');
  assert.equal((html.match(/role="tab"/g) || []).length, 4, 'four tabs');
  assert.match(html, /aria-selected="true"[^>]*>Poids</, 'the weight tab is the one open');
  assert.match(html, /class="big-value">940<small>g<\/small>/, 'the latest weight is the number');
  assert.match(html, /class="chart/, 'the chart is drawn');
  assert.match(html, /data-action="edit-weight" data-weight="w-2"/, 'a history row opens its weigh-in');
  assert.match(html, /data-action="edit-weight" data-weight="w-1"/);
  assert.match(html, /2 relevés/, 'the history count is printed');
  assert.match(html, /class="delta up">↑ 40 g<\/span>/, 'the change since the previous weigh-in is shown');
});

test('a Chon nobody has weighed says so, with no invented number', async () => {
  setLocale('fr');
  await reset('weight');
  const html = await viewPig('pig-1');
  assert.match(html, /class="big-value empty-value">Pas encore de pesée</, 'the empty value is a sentence');
  assert.match(html, /class="pill not-weighed">pas encore pesé</, 'and the pill marks a brand-new Chon');
  assert.match(html, /0 relevé<\/span>/, 'the history count says zero, not nothing');
  assert.doesNotMatch(html, /data-action="edit-weight"/, 'no history row is invented');
  assert.match(html, /data-action="edit-pig" data-pig="pig-1"/, 'the way to edit the Chon stays');
});

test('the care tab lists only this Chon’s rows, and says when there are none', async () => {
  setLocale('fr');
  await reset('care');
  await db.putMany('pigs', [
    { id: 'pig-1', name: 'Morticia', photo: null, birthdate: '2024-03-01', notes: '', createdAt: stamp },
    { id: 'pig-2', name: 'Ophélia', photo: null, birthdate: null, notes: '', createdAt: stamp },
  ]);
  await db.put('tasks', {
    id: 'task-1', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-1', 'pig-2'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  const html = await viewPig('pig-1');
  assert.match(html, /Mon suivi pour Morticia|Les soins de Morticia|soins/i, 'the tab speaks about this Chon');
  assert.equal((html.match(/class="care-row/g) || []).length, 1, 'one line: this Chon only, not the household');
  assert.match(html, /data-task="task-1"/);
  assert.ok(!html.includes('Ophélia'), 'the other Chon never leaks into this tab');
  assert.match(html, /data-action="open-task-form" data-pig="pig-1"/, 'a task can be added from here');
});

test('the care tab on a Chon with nothing reads as an empty state', async () => {
  setLocale('fr');
  await reset('care');
  const html = await viewPig('pig-1');
  assert.match(html, /class="empty"/, 'the empty state is drawn');
  assert.match(html, /Pas encore de soin pour Morticia\./, 'and it names the Chon');
});

test('the photos tab lists open concerns, resolved ones, and standalone treatments', async () => {
  setLocale('fr');
  await reset('photos');
  await db.putMany('symptoms', [
    { id: 'sym-1', pigId: 'pig-1', title: 'Œil qui coule', status: 'open', startDate: daysAgo(4), date: daysAgo(4), notes: '', resolvedAt: null, createdAt: stamp },
    { id: 'sym-2', pigId: 'pig-1', title: 'Peau sèche', status: 'resolved', startDate: daysAgo(40), date: daysAgo(40), notes: '', resolvedAt: `${daysAgo(10)}T10:00:00.000Z`, createdAt: stamp },
  ]);
  await db.put('treatments', {
    id: 'tre-1', pigId: 'pig-1', symptomId: null, name: 'Vitamine C', dose: '1 ml', form: '', frequency: '',
    perDay: null, startDate: daysAgo(3), endDate: null, durationDays: null, status: 'active', notes: '', remind: false,
    taskId: null, createdAt: stamp,
  });
  const html = await viewPig('pig-1');
  assert.match(html, /<h2>Soucis de santé<\/h2>/, 'the tab has its own heading');
  assert.match(html, /class="pill due">1 en cours<\/span>/, 'the open count is announced');
  assert.match(html, /href="#\/symptom\/sym-1"/, 'an open concern opens its own screen');
  assert.match(html, /<h2>Réglés<\/h2>/, 'resolved concerns keep their own heading');
  assert.match(html, /href="#\/symptom\/sym-2"/);
  assert.match(html, /<h2>Traitements<\/h2>/, 'standalone treatments have their own section');
  assert.match(html, /data-action="edit-treatment" data-treatment="tre-1"/);
  assert.match(html, /data-action="open-symptom-form" data-pig="pig-1"/, 'a new concern can be opened');
  assert.match(html, /#\/pig\/pig-1\/photos/, 'the full timeline is one link away');
});

test('the photos tab with nothing at all is still a calm screen', async () => {
  setLocale('fr');
  await reset('photos');
  const html = await viewPig('pig-1');
  assert.match(html, /Aucun souci|aucun souci/i);
  assert.match(html, /data-action="open-symptom-form" data-pig="pig-1"/);
  assert.ok(!html.includes('#/pig/pig-1/photos'), 'no timeline link when there is nothing to show');
});

test('the vet tab shows this Chon’s appointments, then the costs and the total', async () => {
  setLocale('fr');
  await reset('vet');
  await db.putMany('visits', [
    { id: 'v-1', pigId: 'pig-1', date: daysAgo(30), reason: 'Griffes', treatment: '', symptomId: null, cost: 45, invoice: null, createdAt: stamp },
    { id: 'v-2', pigId: 'pig-1', date: daysAgo(2), reason: 'Contrôle', treatment: 'Vitamine C', symptomId: null, cost: 30, invoice: null, createdAt: stamp },
  ]);
  await db.putMany('appointments', [
    { id: 'appt-1', pigId: 'pig-1', title: 'Rappel vaccin', status: 'open', date: daysAgo(-5), time: '10:00', place: 'Clinique', notes: '', concernId: null, visitId: null, createdAt: stamp, doneAt: null },
  ]);
  const html = await viewPig('pig-1');
  assert.match(html, /Rappel vaccin/, 'the planned visit is listed');
  assert.match(html, /data-action="edit-appointment" data-appointment="appt-1"/);
  assert.match(html, /data-action="open-add-veto-sheet" data-pig="pig-1"/, 'one add button, locked to this Chon');
  assert.equal((html.match(/data-action="edit-visit"/g) || []).length, 2, 'both visits are listed');
  assert.match(html, /class="total-box"/, 'the total has its own box');
  assert.match(html, /75/, 'the two visits add up');
  assert.match(html, /data-action="export-pdf" data-pig="pig-1"/, 'this Chon’s PDF export is offered');
});

test('the vet tab on a Chon with no visit says so instead of showing a zero', async () => {
  setLocale('fr');
  await reset('vet');
  const html = await viewPig('pig-1');
  assert.match(html, /Aucun rendez-vous à venir/, 'the appointment list is empty, not missing');
  assert.match(html, /Aucune visite notée/, 'and the cost list says it has nothing');
  assert.doesNotMatch(html, /class="total-box"/, 'no total box for a total of nothing');
});

test('an unknown tab falls back to weight, an unknown Chon to the way back', async () => {
  setLocale('fr');
  await reset('nonsense');
  assert.match(await viewPig('pig-1'), /aria-selected="true"[^>]*>Poids</, 'an unknown tab is not a blank page');
  globalThis.location = { hash: '#/pig/pig-gone' };
  const gone = await viewPig('pig-gone');
  assert.match(gone, /href="#\/pigs"/);
  assert.match(gone, /class="empty/);
});

test('the care count on the tab is the number of rows due, never the whole list', async () => {
  setLocale('fr');
  await reset('weight');
  await db.put('tasks', {
    id: 'task-1', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-1'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await db.put('tasks', {
    id: 'task-2', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-1'], startDate: daysAgo(1), firstDue: todayISO(), paused: false, archivedAt: null, createdAt: stamp,
  });
  /* Task 1 is 30 days late, task 2 is anchored today: both are due, so the
     tab badge says 2 and nothing about the tasks that are not. */
  const html = await viewPig('pig-1');
  assert.match(html, /class="group-count">2</, 'the badge counts the due rows');
});
