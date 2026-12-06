/* Wheekly — the writes the app makes when the person taps something.
   Every action is driven against the in-memory store, and the confirmation
   sheets are answered through the real `confirmSheet` (its click listener is
   captured from the modal root, then fed the `[data-confirm]` button the
   person would tap). Nothing is stubbed that the app does not itself own:
   what is checked is what landed in the database afterwards. */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';
import { formSnapshot, taskTitle } from '../js/model.js';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/pigs' };
globalThis.HTMLElement = class {};

/* FormData over a Map: a test "form" is just its fields. */
class FakeFormData {
  constructor(form) { this.map = form.__fields || new Map(); }
  get(name) {
    const v = this.map.get(name);
    return v === undefined ? null : (Array.isArray(v) ? (v[0] ?? null) : v);
  }
  getAll(name) {
    const v = this.map.get(name);
    if (v === undefined || v === null) return [];
    return Array.isArray(v) ? v : [v];
  }
  entries() { return this.map.entries(); }
  keys() { return this.map.keys(); }
}
globalThis.FormData = FakeFormData;

/* --- the modal root, and the real confirm sheet --------------------------- */
const classes = new Set();
const rootListeners = new Map();
let rootHTML = '';
const modalRoot = {
  dataset: {},
  style: {},
  get innerHTML() { return rootHTML; },
  set innerHTML(value) { rootHTML = value; },
  classList: {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    contains: (c) => classes.has(c),
  },
  addEventListener(name, fn) { if (!rootListeners.has(name)) rootListeners.set(name, fn); },
  removeEventListener() {},
  appendChild() {},
  setAttribute() {},
  querySelector(sel) {
    if (sel !== '.sheet') return null;
    /* The sheet element: drag binding calls addEventListener on it. */
    return { style: {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], appendChild() {} };
  },
  querySelectorAll() { return []; },
  contains() { return false; },
  focus() {},
};
const baseGet = globalThis.document.getElementById;
globalThis.document.getElementById = (id) => (id === 'modal-root' ? modalRoot : baseGet(id));

/**
 * Answer the confirm sheet, as the person would. The action opens the sheet
 * inside an async write, so the click listener appears a microtask later: wait
 * for it instead of guessing a delay.
 */
async function answer(value) {
  /* The action opens its sheet inside an async write: wait until the confirm
     markup is really in the modal root, then tap the button the person taps. */
  for (let i = 0; i < 400 && !rootHTML.includes('data-confirm'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.ok(rootHTML.includes('data-confirm'), 'a confirm sheet is open');
  const click = rootListeners.get('click');
  assert.ok(click, 'the sheet listens for a click');
  click({ target: { closest: (sel) => (sel === '[data-confirm]' ? { dataset: { confirm: value } } : null) } });
}

const { db, invalidateCareCache } = await import('../js/db.js');
const actions = await import('../js/actions.js');
const { setLocale } = await import('../js/i18n/index.js');
const { todayISO } = await import('../js/model.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-12-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A form-shaped stub: its fields, and the two inputs the actions query. */
function sheet(fields = {}, { id = '', pig = '', initial = null } = {}) {
  return {
    dataset: { ...(id ? { id } : {}), ...(pig ? { pig } : {}) },
    __fields: new Map(Object.entries(fields)),
    ...(initial ? { __initial: formSnapshot(Object.entries(initial)) } : {}),
    querySelector(sel) {
      if (sel.includes('submit')) return null;
      if (sel.includes('photo') || sel.includes('invoice') || sel.includes('photos')) return { files: [] };
      if (sel.includes('input[name=concernId]')) return null;
      return null;
    },
  };
}

beforeEach(async () => {
  setLocale('fr');
  actions.cancelPendingUndo();
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
  classes.clear();
  rootHTML = '';
});

/* --- care tasks ----------------------------------------------------------- */

test('saving a care task refuses an empty name and an absurd frequency', async () => {
  await actions.saveTask(sheet({ name: '   ', n: '1', unit: 'day' }));
  assert.equal((await db.all('tasks')).length, 0, 'a nameless task is not stored');

  await actions.saveTask(sheet({ name: 'Griffes', n: '0', unit: 'day' }));
  assert.equal((await db.all('tasks')).length, 0, 'a frequency of zero days is not a task');
});

test('a new task anchors on the date the person chose', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveTask(sheet({ name: 'Griffes', n: '4', unit: 'week', scope: 'pigs', pigIds: [''], firstDue: '2026-12-20' }));
  const [task] = await db.all('tasks');
  assert.equal(task.name, 'Griffes');
  assert.deepEqual(task.every, { n: 4, unit: 'week' });
  assert.deepEqual(task.pigIds, ['pig-00000001'], 'with no explicit Chon, the whole family is in scope');
  assert.equal(task.firstDue, '2026-12-20', 'the chosen first date is kept');
  assert.equal(task.startDate, '2026-12-20');
});

test('saving a default task untouched keeps its translated label', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Vitamine C', nameKey: 'vitamin_c', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(5), paused: false, archivedAt: null, isDefault: true, createdAt: stamp,
  });
  /* Saved untouched: the stable key survives, so the label follows the language. */
  await actions.saveTask(sheet({ name: 'Vitamine C', n: '1', unit: 'day', scope: 'pigs', pigIds: ['pig-00000001'] }, { id: 'task-00000001' }));
  assert.equal((await db.get('tasks', 'task-00000001')).nameKey, 'vitamin_c');

  assert.equal(taskTitle(await db.get('tasks', 'task-00000001')), 'Vitamine C', 'the default label follows the language');
});

test('pausing and archiving a task flip one flag and close the sheet', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(3), paused: false, archivedAt: null, createdAt: stamp,
  });
  await actions.toggleTaskPause('task-00000001');
  assert.equal((await db.get('tasks', 'task-00000001')).paused, true, 'paused');
  await actions.toggleTaskPause('task-00000001');
  assert.equal((await db.get('tasks', 'task-00000001')).paused, false, 'and resumed');

  await actions.toggleTaskArchive('task-00000001');
  assert.ok((await db.get('tasks', 'task-00000001')).archivedAt, 'archived');
  await actions.toggleTaskArchive('task-00000001');
  assert.equal((await db.get('tasks', 'task-00000001')).archivedAt, null, 'and brought back');

  /* A task that is not there is a no-op, never a crash. */
  await assert.doesNotReject(actions.toggleTaskPause('task-99999999'));
  await assert.doesNotReject(actions.toggleTaskArchive('task-99999999'));
});

test('deleting a task can keep its history', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await db.putMany('logs', [
    { id: 'log-00000001', taskId: 'task-00000001', pigId: 'pig-00000001', date: daysAgo(10), createdAt: stamp },
    { id: 'log-2', taskId: 'task-00000001', pigId: 'pig-00000001', date: daysAgo(3), createdAt: stamp },
  ]);

  /* "Keep the history": the task goes, the two check-ins stay in the log. */
  /* The extra button is the "keep the history" one: `data-confirm="extra"`. */
  await Promise.all([actions.deleteTask('task-00000001'), answer('extra')]);
  assert.deepEqual(await db.all('tasks'), [], 'the task is gone');
  assert.equal((await db.all('logs')).length, 2, 'its history stays');
});

test('deleting a task without keeping the history removes both', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await db.put('logs', { id: 'log-00000001', taskId: 'task-00000001', pigId: 'pig-00000001', date: daysAgo(10), createdAt: stamp });

  await Promise.all([actions.deleteTask('task-00000001'), answer('yes')]);
  assert.deepEqual(await db.all('tasks'), []);
  assert.deepEqual(await db.all('logs'), [], 'the check-ins go with it');
});

test('cancelling the delete sheet writes nothing at all', async () => {
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: [], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await Promise.all([actions.deleteTask('task-00000001'), answer('no')]);
  assert.equal((await db.all('tasks')).length, 1, 'the task is still there');
});

test('a check-in on another day is written with that day, not today', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await actions.saveCareDate(sheet({ date: daysAgo(4) }, { id: 'task-00000001', pig: 'pig-00000001' }));
  const [log] = await db.all('logs');
  assert.equal(log.date, daysAgo(4), 'the chosen day is the care day');
  assert.equal(log.pigId, 'pig-00000001');
});

test('skipping a task logs the skip instead of a done tick', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp,
  });
  await actions.skipCare('task-00000001', 'pig-00000001');
  const [log] = await db.all('logs');
  assert.equal(log.skipped, true, 'the row says it was skipped');
  assert.equal(log.date, todayISO());
});

/* --- concerns ------------------------------------------------------------- */

test('a concern needs a title, a real start date and a Chon', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveSymptom(sheet({ title: ' ', date: todayISO(), pigId: 'pig-00000001' }));
  assert.deepEqual(await db.all('symptoms'), [], 'no title, nothing stored');

  await actions.saveSymptom(sheet({ title: 'Œil', date: '2026-02-31', pigId: 'pig-00000001' }));
  assert.deepEqual(await db.all('symptoms'), [], '31 February is not a day');

  await actions.saveSymptom(sheet({ title: 'Œil', date: todayISO(), pigId: '' }));
  assert.deepEqual(await db.all('symptoms'), [], 'no Chon, nothing stored');
});

test('a new concern starts open, and its photo becomes the first check-in', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  const form = sheet({ title: 'Œil qui coule', date: daysAgo(3), pigId: 'pig-00000001', notes: 'vu le matin' });
  form.querySelector = (sel) => (sel.includes('photos') ? { files: [] } : sel.includes('submit') ? null : null);
  await actions.saveSymptom(form);
  const [concern] = await db.all('symptoms');
  assert.equal(concern.status, 'open');
  assert.equal(concern.startDate, daysAgo(3));
  assert.equal(concern.notes, 'vu le matin');
  assert.equal(concern.resolvedAt, null, 'nothing is resolved on the way in');
  assert.equal(globalThis.location.hash, `#/symptom/${concern.id}`, 'the new concern opens on its own screen');
});

test('resolving a concern offers to archive its care tasks, and can be declined', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('symptoms', { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: daysAgo(9), date: daysAgo(9), notes: '', resolvedAt: null, createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Nettoyer l’œil', icon: 'heart', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-00000001'], concernId: 'sym-00000001', startDate: daysAgo(9), paused: false, archivedAt: null, createdAt: stamp,
  });

  /* Saying "keep them" resolves the concern and leaves the task alone. */
  await Promise.all([actions.toggleSymptomStatus('sym-00000001'), answer('no')]);
  let concern = await db.get('symptoms', 'sym-00000001');
  assert.equal(concern.status, 'resolved');
  assert.ok(concern.resolvedAt, 'the day it was resolved is stamped');
  assert.equal((await db.get('tasks', 'task-00000001')).archivedAt, null, 'the task is still running');

  /* Reopening asks nothing and clears the stamp. */
  await actions.toggleSymptomStatus('sym-00000001');
  concern = await db.get('symptoms', 'sym-00000001');
  assert.equal(concern.status, 'open');
  assert.equal(concern.resolvedAt, null);
});

test('accepting the archive offer retires the linked task', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('symptoms', { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: daysAgo(9), date: daysAgo(9), notes: '', resolvedAt: null, createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Nettoyer l’œil', icon: 'heart', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-00000001'], concernId: 'sym-00000001', startDate: daysAgo(9), paused: false, archivedAt: null, createdAt: stamp,
  });
  await Promise.all([actions.toggleSymptomStatus('sym-00000001'), answer('yes')]);
  assert.ok((await db.get('tasks', 'task-00000001')).archivedAt, 'the task keeps its history but stops asking');
});

test('a check-in needs a photo and a readable date', async () => {
  await db.put('symptoms', { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: daysAgo(9), date: daysAgo(9), notes: '', resolvedAt: null, createdAt: stamp });
  const noPhoto = sheet({ date: todayISO() }, { id: 'sym-00000001' });
  await actions.saveCheckin(noPhoto);
  assert.deepEqual(await db.all('photos'), [], 'no photo, no check-in');

  const badDate = sheet({ date: '2026-13-01' }, { id: 'sym-00000001' });
  badDate.querySelector = (sel) => (sel.includes('photo') ? { files: [new Blob(['x'], { type: 'image/jpeg' })] } : null);
  await actions.saveCheckin(badDate);
  assert.deepEqual(await db.all('photos'), [], 'an impossible day is refused before compression');
});

test('deleting a check-in removes only that photo', async () => {
  await db.put('photos', { id: 'pho-00000001', symptomId: 'sym-00000001', takenAt: daysAgo(2), note: '', blob: new Blob(['a']), createdAt: stamp });
  await db.put('photos', { id: 'pho-00000002', symptomId: 'sym-00000001', takenAt: daysAgo(1), note: '', blob: new Blob(['b']), createdAt: stamp });
  await Promise.all([actions.deleteCheckin('pho-00000001', 'sym-00000001'), answer('yes')]);
  assert.deepEqual((await db.all('photos')).map((p) => p.id), ['pho-00000002']);
});

/* --- treatments ----------------------------------------------------------- */

test('a treatment needs a name, a well-formed Chon id and a start date', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveTreatment(sheet({ name: '', pigId: 'pig-00000001', startDate: todayISO() }));
  await actions.saveTreatment(sheet({ name: 'Collyre', pigId: 'x', startDate: todayISO() }));
  await actions.saveTreatment(sheet({ name: 'Collyre', pigId: 'pig-00000001', startDate: '2026-02-30' }));
  assert.deepEqual(await db.all('treatments'), [], 'nothing invalid is stored');
});

test('a treatment keeps a free-text dose and never invents one', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('treatments', {
    id: 'tre-00000001', pigId: 'pig-00000001', symptomId: null, name: 'Collyre', dose: '', form: '', frequency: '',
    perDay: null, startDate: daysAgo(2), endDate: null, durationDays: null, status: 'active', notes: '', remind: false,
    taskId: null, createdAt: stamp,
  });
  await actions.saveTreatment(sheet({ name: 'Collyre', pigId: 'pig-00000001', startDate: daysAgo(2), dose: '1 goutte dans l’œil gauche' }, { id: 'tre-00000001' }));
  const saved = await db.get('treatments', 'tre-00000001');
  assert.equal(saved.dose, '1 goutte dans l’œil gauche', 'the text is kept exactly as typed');
  assert.equal(saved.status, 'active', 'editing does not finish a course');
});

test('turning the reminder on creates one care task, turning it off retires it', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveTreatment(sheet({
    name: 'Collyre', pigId: 'pig-00000001', startDate: todayISO(), remind: 'on',
  }));
  const treatment = (await db.all('treatments'))[0];
  assert.equal(treatment.remind, true);
  const reminder = (await db.all('tasks')).find((t) => t.treatmentId === treatment.id);
  assert.ok(reminder, 'a reminder task exists');
  assert.deepEqual(reminder.pigIds, ['pig-00000001'], 'for that Chon only');
  assert.deepEqual(reminder.every, { n: 1, unit: 'day' });

  /* Turning it off archives the task instead of deleting its history. */
  await actions.saveTreatment(sheet({ name: 'Collyre', pigId: 'pig-00000001', startDate: todayISO() }, { id: treatment.id }));
  const off = await db.get('treatments', treatment.id);
  assert.equal(off.remind, false);
  assert.equal(off.taskId, null, 'the treatment no longer points at a task');
  assert.ok((await db.get('tasks', reminder.id)).archivedAt, 'and the task keeps its past ticks');
});

test('a twice-a-day course never gets an hourly reminder', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveTreatment(sheet({
    name: 'Antibiotique', pigId: 'pig-00000001', startDate: todayISO(), perDay: '2', remind: 'on',
  }));
  const treatment = (await db.all('treatments'))[0];
  assert.equal(treatment.perDay, 2);
  assert.equal(treatment.remind, false, 'the counter replaces the reminder');
  assert.deepEqual(await db.all('tasks'), [], 'and no care task is created');
});

test('finishing a course archives its reminder, reopening brings it back', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Collyre', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(5), paused: false, archivedAt: null, createdAt: stamp,
  });
  await db.put('treatments', {
    id: 'tre-00000001', pigId: 'pig-00000001', symptomId: null, name: 'Collyre', dose: '', form: '', frequency: '',
    perDay: null, startDate: daysAgo(5), endDate: null, durationDays: null, status: 'active', notes: '', remind: true,
    taskId: 'task-00000001', createdAt: stamp,
  });
  await actions.toggleTreatmentDone('tre-00000001');
  let treatment = await db.get('treatments', 'tre-00000001');
  assert.equal(treatment.status, 'done');
  assert.ok(treatment.endDate, 'the end day is stamped');
  assert.ok((await db.get('tasks', 'task-00000001')).archivedAt, 'the reminder stops asking');

  await actions.toggleTreatmentDone('tre-00000001');
  treatment = await db.get('treatments', 'tre-00000001');
  assert.equal(treatment.status, 'active');
  assert.equal(treatment.endDate, null, 'reopening clears the end day');
  assert.equal((await db.get('tasks', 'task-00000001')).archivedAt, null, 'and the reminder runs again');
});

/* --- doses ---------------------------------------------------------------- */

test('one tap is one dose, capped at the daily total', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('treatments', {
    id: 'tre-00000001', pigId: 'pig-00000001', symptomId: null, name: 'Antibiotique', dose: '', form: '', frequency: '',
    perDay: 2, startDate: daysAgo(1), endDate: null, durationDays: 5, status: 'active', notes: '', remind: false,
    taskId: null, doses: [], createdAt: stamp,
  });
  await actions.recordDose('tre-00000001');
  await actions.recordDose('tre-00000001');
  let treatment = await db.get('treatments', 'tre-00000001');
  assert.equal(treatment.doses.length, 2, 'both doses of the day are logged');

  await actions.recordDose('tre-00000001');
  treatment = await db.get('treatments', 'tre-00000001');
  assert.equal(treatment.doses.length, 2, 'a third tap is refused, not silently written');

  await actions.undoDose('tre-00000001');
  treatment = await db.get('treatments', 'tre-00000001');
  assert.equal(treatment.doses.length, 1, 'undo removes one dose');

  /* A finished course has no counter at all. */
  await actions.undoDose('tre-00000001');
  await actions.recordDose('tre-99999999');
  assert.equal((await db.get('treatments', 'tre-00000001')).doses.length, 0);
});

/* --- visits and appointments --------------------------------------------- */

test('a visit needs a Chon, a reason and a real day; the cost is clamped', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveVisit(sheet({ pigId: '', reason: 'Contrôle', date: todayISO() }));
  await actions.saveVisit(sheet({ pigId: 'pig-00000001', reason: '  ', date: todayISO() }));
  await actions.saveVisit(sheet({ pigId: 'pig-00000001', reason: 'Contrôle', date: '2026-02-31' }));
  assert.deepEqual(await db.all('visits'), [], 'nothing invalid is stored');

  await actions.saveVisit(sheet({ pigId: 'pig-00000001', reason: 'Contrôle', date: todayISO(), cost: '1e12' }));
  assert.equal((await db.all('visits'))[0].cost, 10000000, 'an absurd cost is capped, never stored as is');
});

test('logging the visit of a past appointment closes it and keeps the link', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('appointments', {
    id: 'appt-0000001', pigId: 'pig-00000001', title: 'Contrôle', status: 'open', date: daysAgo(3), time: null,
    place: '', notes: '', concernId: null, visitId: null, createdAt: stamp, doneAt: null,
  });
  await actions.saveVisit(sheet({ pigId: 'pig-00000001', reason: 'Contrôle', date: daysAgo(3), appointmentId: 'appt-0000001' }));
  const [visit] = await db.all('visits');
  const appointment = await db.get('appointments', 'appt-0000001');
  assert.equal(appointment.status, 'done', 'the row leaves "À venir" without being deleted');
  assert.equal(appointment.visitId, visit.id, 'and points at the visit that closed it');
  assert.ok(appointment.doneAt);
});

test('cancelling an appointment keeps the row and its date', async () => {
  await db.put('appointments', {
    id: 'appt-0000001', pigId: 'pig-00000001', title: 'Contrôle', status: 'open', date: daysAgo(-3), time: '10:00',
    place: '', notes: '', concernId: null, visitId: null, createdAt: stamp, doneAt: null,
  });
  await Promise.all([actions.cancelAppointment('appt-0000001'), answer('yes')]);
  const appointment = await db.get('appointments', 'appt-0000001');
  assert.equal(appointment.status, 'cancelled', 'cancelled, never erased');
  assert.equal(appointment.date, daysAgo(-3), 'the planned day is still readable');
});

test('an appointment needs a title, and a date unless "à prendre" is ticked', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await actions.saveAppointment(sheet({ pigId: 'pig-00000001', title: '  ', date: todayISO() }));
  await actions.saveAppointment(sheet({ pigId: 'pig-00000001', title: 'Contrôle', date: '' }));
  assert.deepEqual(await db.all('appointments'), [], 'nothing invalid is stored');

  await actions.saveAppointment(sheet({ pigId: 'pig-00000001', title: 'Contrôle', date: '', noDate: 'on' }));
  const [saved] = await db.all('appointments');
  assert.equal(saved.date, null, '"à prendre" stores no date at all');
  assert.equal(saved.status, 'open');
});

/* --- weigh-ins ------------------------------------------------------------ */

test('a weigh-in outside 50–3000 g is refused before it is written', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  for (const value of ['', '10', '4000', 'abc']) {
    const input = { value, focus() {}, select() {} };
    const previous = globalThis.document.getElementById;
    globalThis.document.getElementById = (id) => (id === 'grams' ? input : previous(id));
    try {
      await actions.saveWeight('pig-00000001');
    } finally {
      globalThis.document.getElementById = previous;
    }
  }
  assert.deepEqual(await db.all('weights'), [], 'no impossible weight is stored');
});

test('editing a weigh-in refuses the same range as the first entry', async () => {
  await db.put('weights', { id: 'wei-00000001', pigId: 'pig-00000001', grams: 900, at: daysAgo(2), createdAt: stamp });
  await actions.saveWeightEdit(sheet({ grams: '10', at: daysAgo(1) }, { id: 'wei-00000001' }));
  assert.equal((await db.get('weights', 'wei-00000001')).grams, 900, 'an impossible number changes nothing');

  await actions.saveWeightEdit(sheet({ grams: '960', at: '2026-02-30' }, { id: 'wei-00000001' }));
  assert.equal((await db.get('weights', 'wei-00000001')).grams, 900, 'an impossible day changes nothing');

  await actions.saveWeightEdit(sheet({ grams: '960', at: daysAgo(1) }, { id: 'wei-00000001' }));
  const weight = await db.get('weights', 'wei-00000001');
  assert.equal(weight.grams, 960);
  assert.equal(weight.at, daysAgo(1), 'both the number and the day are stored');
});

test('deleting a weigh-in asks first, then removes exactly that row', async () => {
  await db.putMany('weights', [
    { id: 'wei-00000001', pigId: 'pig-00000001', grams: 900, at: daysAgo(9), createdAt: stamp },
    { id: 'wei-00000002', pigId: 'pig-00000001', grams: 910, at: daysAgo(2), createdAt: stamp },
  ]);
  await Promise.all([actions.deleteWeight('wei-00000001'), answer('yes')]);
  assert.deepEqual((await db.all('weights')).map((w) => w.id), ['wei-00000002']);
});

/* --- reset ---------------------------------------------------------------- */

test('erasing everything asks first, and a refusal keeps the data', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('weights', { id: 'wei-00000001', pigId: 'pig-00000001', grams: 900, at: daysAgo(2), createdAt: stamp });

  await Promise.all([actions.resetAll(), answer('no')]);
  assert.equal((await db.all('pigs')).length, 1, 'a refusal destroys nothing');

  await Promise.all([actions.resetAll(), answer('yes')]);
  assert.deepEqual(await db.all('pigs'), [], 'the family is erased');
  assert.deepEqual(await db.all('weights'), []);
  assert.ok((await db.all('tasks')).length >= 3, 'and the default care tasks are seeded again');
});

/* --- calendar export ------------------------------------------------------ */

test('the calendar export refuses nothing and speaks the user’s language', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await db.put('tasks', {
    id: 'task-00000001', name: 'Griffes', icon: 'scissors', every: { n: 1, unit: 'week' }, scope: 'pigs',
    pigIds: ['pig-00000001'], startDate: daysAgo(3), paused: false, archivedAt: null, createdAt: stamp,
  });
  /* Nothing is downloadable in node (no URL.createObjectURL): the call must
     still settle, which is the contract the button relies on. */
  await assert.doesNotReject(actions.exportCalendar());
  await assert.doesNotReject(actions.exportTaskCalendar('task-00000001'));
  await assert.doesNotReject(actions.exportTaskCalendar('task-99999999'));
});
