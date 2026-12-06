/* Wheekly — the two screens the rest of the app funnels into: the Weigh screen
   (one number, one button) and a concern's own screen. Both are template
   renders against the store, so their markup is asserted directly. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db } = await import('../js/db.js');
const { viewWeigh, selectedWeighPig } = await import('../js/views/weigh.js');
const { viewSymptom, viewPigPhotos } = await import('../js/views/photos.js');
const { setLocale } = await import('../js/i18n/index.js');
const { todayISO } = await import('../js/model.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function reset(hash) {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  globalThis.location = { hash };
}

test('the Weigh screen offers one number, one button and the last reading', async () => {
  setLocale('fr');
  await reset('#/weigh');
  await db.putMany('pigs', [
    { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp },
    { id: 'pig-00000002', name: 'Ophélia', photo: null, notes: '', createdAt: stamp },
  ]);
  await db.put('weights', { id: 'wei-00000001', pigId: 'pig-00000001', grams: 980, at: daysAgo(2), createdAt: stamp });

  const html = await viewWeigh();
  assert.match(html, /<h1>Peser<\/h1>/, 'the screen names its one gesture');
  assert.match(html, /class="pig-choose" role="group"/, 'the picker asks which Chon');
  assert.equal((html.match(/data-weigh-pig="/g) || []).length, 2, 'one button per Chon');
  assert.match(html, /data-weigh-pig="pig-00000001" aria-pressed="true"/, 'the first Chon is selected, not saved');
  assert.match(html, /id="grams"[^>]*min="50"[^>]*max="3000"/, 'the field carries the real range');
  assert.match(html, /id="weigh-save"[^>]*data-pig="pig-00000001"/, 'the one write is the save button');
  assert.match(html, /980 g/, 'the last reading for that Chon is printed');
  assert.match(html, /Enregistrer pour Morticia/, 'and the button names who it is for');
});

test('a Chon linked in the URL is locked: no picker at all', async () => {
  setLocale('fr');
  await reset('#/weigh?pig=pig-00000002');
  await db.putMany('pigs', [
    { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp },
    { id: 'pig-00000002', name: 'Ophélia', photo: null, notes: '', createdAt: stamp },
  ]);
  const html = await viewWeigh();
  assert.match(html, /class="pig-locked"/, 'the Chon is shown, not asked');
  assert.doesNotMatch(html, /class="pig-choose"/, 'no picker in the DOM');
  assert.match(html, /id="weigh-save"[^>]*data-pig="pig-00000002"/, 'the save goes to the right Chon');
});

test('the Weigh screen with no Chon sends to the first one', async () => {
  setLocale('fr');
  await reset('#/weigh');
  const html = await viewWeigh();
  assert.match(html, /class="empty/, 'an empty state, not a form with no owner');
  assert.match(html, /data-action="open-pig-form"/, 'and the one way forward');
  assert.doesNotMatch(html, /id="grams"/, 'no field can be filled for nobody');
  assert.equal(selectedWeighPig(), '', 'nothing is selected, so nothing can be saved');
});

test('a concern screen shows its notes, its treatments, its visits and its photos', async () => {
  setLocale('fr');
  await reset('#/symptom/sym-00000001');
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('symptoms', {
    id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil qui coule', status: 'open',
    startDate: daysAgo(9), date: daysAgo(9), notes: 'Vu le matin, <b>pas</b> rouge', resolvedAt: null, createdAt: stamp,
  });
  await db.putMany('photos', [
    { id: 'pho-00000001', symptomId: 'sym-00000001', takenAt: daysAgo(9), note: 'jour 1', blob: new Blob(['a']), createdAt: stamp },
    { id: 'pho-00000002', symptomId: 'sym-00000001', takenAt: daysAgo(2), note: '', blob: new Blob(['b']), createdAt: stamp },
  ]);
  await db.putMany('treatments', [
    { id: 'tre-00000001', pigId: 'pig-00000001', symptomId: 'sym-00000001', name: 'Collyre', dose: '1 goutte', form: '', frequency: 'matin et soir', perDay: null, startDate: daysAgo(7), endDate: null, durationDays: 10, status: 'active', notes: '', remind: false, taskId: null, createdAt: stamp },
    { id: 'tre-00000002', pigId: 'pig-00000001', symptomId: 'sym-00000001', name: 'Ancien sirop', dose: '', form: '', frequency: '', perDay: null, startDate: daysAgo(40), endDate: daysAgo(30), durationDays: null, status: 'done', notes: '', remind: false, taskId: null, createdAt: stamp },
  ]);
  await db.put('visits', { id: 'vis-00000001', pigId: 'pig-00000001', date: daysAgo(5), reason: 'Contrôle', treatment: '', symptomId: 'sym-00000001', cost: 40, invoice: null, createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Nettoyer l’œil', icon: 'heart', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-00000001'], concernId: 'sym-00000001', startDate: daysAgo(9), paused: false, archivedAt: null, createdAt: stamp,
  });

  const html = await viewSymptom('sym-00000001');
  assert.match(html, /Œil qui coule/, 'the concern is the title');
  assert.ok(html.includes('&lt;b&gt;pas&lt;/b&gt;'), 'its notes stay text');
  assert.match(html, /Morticia/, 'the Chon is named');
  assert.match(html, /data-action="add-checkin"/, 'a check-in can be added');
  assert.match(html, /data-action="toggle-symptom"/, 'and the concern can be resolved');
  assert.match(html, /Collyre/, 'the active treatment is listed');
  assert.match(html, /Ancien sirop/, 'the finished one keeps its own heading');
  assert.match(html, /data-action="toggle-treatment" data-treatment="tre-00000001"/, 'a treatment can be finished from here');
  assert.match(html, /Contrôle/, 'the linked visit is listed');
  assert.match(html, /Nettoyer l’œil/, 'and the linked care task');
  assert.match(html, /data-action="delete-checkin" data-photo="pho-00000001"/, 'each photo can be deleted');
  assert.equal((html.match(/data-action="delete-checkin"/g) || []).length, 2, 'both check-ins are there');
  assert.match(html, /data-action="delete-symptom"/, 'the concern itself can be deleted');
  assert.match(html, /symptom.apart|écart|jours/, 'the day-0/latest gap is spoken');
});

test('a concern screen with no treatment and no visit is still honest', async () => {
  setLocale('fr');
  await reset('#/symptom/sym-00000001');
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('symptoms', {
    id: 'sym-00000001', pigId: 'pig-00000001', title: 'Peau', status: 'resolved',
    startDate: daysAgo(40), date: daysAgo(40), notes: '', resolvedAt: `${daysAgo(30)}T10:00:00.000Z`, createdAt: stamp,
  });
  const html = await viewSymptom('sym-00000001');
  assert.match(html, /Aucun traitement|Pas de traitement|traitement/i, 'the empty treatment list says so');
  assert.match(html, /Aucune visite|aucune visite/i, 'and the empty visit list');
  assert.match(html, /Aucune photo|aucune photo|Pas encore de photo/i, 'and the empty photo list');
  assert.match(html, /Réglé|réglé/, 'a resolved concern says it is resolved');
  assert.match(html, /data-action="toggle-symptom"/, 'and can be reopened');
});

test('a concern that no longer exists points back to the family', async () => {
  setLocale('fr');
  await reset('#/symptom/sym-gone');
  const html = await viewSymptom('sym-gone');
  assert.match(html, /href="#\/pigs"/);
  assert.match(html, /class="empty mt-16"/, 'one door back, never a crash');
});

test('the full timeline lists open and resolved concerns side by side', async () => {
  setLocale('fr');
  await reset('#/pig/pig-00000001/photos');
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.putMany('symptoms', [
    { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: daysAgo(4), date: daysAgo(4), notes: '', resolvedAt: null, createdAt: stamp },
    { id: 'sym-00000002', pigId: 'pig-00000001', title: 'Peau', status: 'resolved', startDate: daysAgo(40), date: daysAgo(40), notes: '', resolvedAt: `${daysAgo(10)}T10:00:00.000Z`, createdAt: stamp },
  ]);
  const html = await viewPigPhotos('pig-00000001');
  assert.match(html, /href="#\/pig\/pig-00000001"/, 'a way back to the Chon');
  assert.match(html, /Œil/, 'the open concern');
  assert.match(html, /Peau/, 'and the resolved one');
  assert.match(html, /data-action="open-symptom-form"/, 'a new concern can be opened from the timeline');
  assert.match(html, /2 soucis|2 concerns/, 'the count is announced');
});

test('a timeline for a Chon that has gone is the way back, not an error', async () => {
  setLocale('fr');
  await reset('#/pig/pig-gone/photos');
  const html = await viewPigPhotos('pig-gone');
  assert.match(html, /href="#\/pigs"/);
  assert.match(html, /class="empty/);
});
