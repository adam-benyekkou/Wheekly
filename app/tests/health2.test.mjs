/* Wheekly — health concerns, second pass.
   What these tests protect:
     - a concern is created from a Chon page with no Chon picker and no
       mandatory photo, from one clear button at the bottom of the list;
     - a care task can point at one open concern of its own Chon, and older
       tasks without the field keep validating and round-tripping;
     - a vet visit can be attached to an open or recently resolved concern,
       and the row shows it;
     - resolving a concern only offers to archive the linked care tasks;
     - both PDFs print the linked concern and the linked care.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const store = new Map();
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  getElementById() { return null; },
  documentElement: {},
  body: {},
};
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};

const {
  openConcerns, visitConcerns, tasksForConcern, validateSnapshot, migrateSnapshotToV3,
  isValidId, todayISO, addDays,
} = await import('../js/model.js');
const { symptomFormHTML, taskFormHTML, visitFormHTML } = await import('../js/forms.js');
const { vetRowHTML } = await import('../js/views/vet.js');
const { setLocale } = await import('../js/i18n/index.js');
const { DICT } = await import('../js/i18n/dict.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

const PIG = { id: 'pig-ophelia', name: 'Ophélia', photo: null, createdAt: '2026-01-01T09:00:00.000Z' };
const OTHER = { id: 'pig-morticia', name: 'Morticia', photo: null, createdAt: '2026-01-02T09:00:00.000Z' };
const concern = (over = {}) => ({
  id: 'symp-0001', pigId: PIG.id, title: 'Œil qui coule', notes: '', status: 'open',
  startDate: '2026-11-01', date: '2026-11-01', resolvedAt: null, createdAt: '2026-11-01T09:00:00.000Z',
  ...over,
});
const task = (over = {}) => ({
  id: 'task-0001', name: 'Collyre', icon: 'pill', every: { n: 1, unit: 'day' },
  scope: 'pigs', pigIds: [PIG.id], startDate: '2026-11-01', paused: false,
  archivedAt: null, isDefault: false, createdAt: '2026-11-01T09:00:00.000Z', ...over,
});


/* The app now defaults to English; these assertions are about the French UI. */
setLocale('fr');
test('a concern is created from a Chon page with no picker and no mandatory photo', () => {
  setLocale('fr');
  const html = symptomFormHTML(PIG.id, [PIG, OTHER], null, true);
  assert.doesNotMatch(html, /class="pig-checks"/, 'no Chon radio list');
  assert.doesNotMatch(html, /type="radio" name="pigId"/);
  assert.match(html, /<input type="hidden" name="pigId" value="pig-ophelia">/);
  assert.match(html, /Ophélia/, 'the Chon is named, not asked again');
  const file = html.match(/<input type="file" name="photos"[^>]*>/)[0];
  assert.doesNotMatch(file, /\brequired\b/, 'the photo is optional');
  assert.match(html, /name="notes"/, 'notes are part of the concern');
  assert.match(html, /Créer le souci/);
  const actions = read('js', 'actions.js');
  assert.doesNotMatch(actions, /if \(!files\.length\) \{ toast\(t\('toast\.photo_needed'\)\)/, 'no photo gate on creation');
});

test('the empty Soucis tab is one sentence and one full-width add button', () => {
  setLocale('fr');
  const pig = read('js', 'views', 'pig.js');
  const buttons = (pig.match(/data-action="open-symptom-form"/g) || []).length;
  assert.equal(buttons, 1, 'exactly one add button');
  assert.match(pig, /class="btn block" data-action="open-symptom-form"/, 'full-width and primary');
  assert.equal(DICT.fr['pig.no_dossiers'], 'Aucun souci noté pour ce Chon.');
  assert.equal(DICT.en['pig.no_dossiers'], 'No health concerns for this pig yet.');
  assert.equal(DICT.fr['pig.new_dossier'], 'Ajouter un souci');
  assert.match(DICT.fr['pig.no_dossiers'], /Chon/, '« Chon » stays capitalised');
});

test('only open concerns of the right Chon are offered to a care task', () => {
  const symptoms = [
    concern(),
    concern({ id: 'symp-0002', title: 'Dents', status: 'resolved', resolvedAt: '2026-11-20T09:00:00.000Z' }),
    concern({ id: 'symp-0003', title: 'Nez sec', pigId: OTHER.id }),
  ];
  assert.deepEqual(openConcerns(symptoms, PIG.id).map((s) => s.id), ['symp-0001']);
  assert.deepEqual(openConcerns(symptoms, OTHER.id).map((s) => s.id), ['symp-0003']);
  assert.deepEqual(openConcerns(symptoms, ''), []);
});

test('the care form shows the concern rows only for one Chon, “Aucun” first', () => {
  setLocale('fr');
  const concerns = [concern(), concern({ id: 'symp-0002', title: 'Dents' })];
  const byPig = { [PIG.id]: concerns, [OTHER.id]: [concern({ id: 'symp-0003', title: 'Nez sec', pigId: OTHER.id })] };
  const locked = taskFormHTML(null, [PIG, OTHER], PIG, { concernsByPig: byPig });
  assert.match(locked, /Lié à un souci/);
  assert.match(locked, /<input type="radio" name="concernId" value="" checked/);
  assert.match(locked, /Œil qui coule/);
  assert.match(locked, /Dents/);
  assert.doesNotMatch(locked, /Nez sec/, 'another Chon’s concern never leaks');
  /* Editing an existing single-pig task keeps its chosen concern. */
  const edit = taskFormHTML(task({ concernId: 'symp-0002' }), [PIG, OTHER], null, { concernsByPig: byPig });
  assert.match(edit, /value="symp-0002" checked/);
  assert.doesNotMatch(edit, /id="task-concern-field" hidden/, 'shown for a single-pig edit');
  /* Shared multi-pig form: the field starts hidden and every group disabled. */
  const shared = taskFormHTML(null, [PIG, OTHER], null, { concernsByPig: byPig });
  assert.match(shared, /id="task-concern-field" hidden/);
  assert.match(shared, /data-concern-group="pig-ophelia" hidden/);
  assert.match(shared, /name="concernId" value="symp-0001" {2}disabled/);
  /* No concern at all: no empty field, just the rest of the task form. */
  assert.doesNotMatch(taskFormHTML(null, [PIG], PIG, { concernsByPig: {} }), /name="concernId"/);
});

test('concernId is optional: old tasks validate, new ones round-trip', () => {
  setLocale('fr');
  const base = { pigs: [PIG], weights: [], tasks: [], logs: [], symptoms: [concern()], photos: [], visits: [] };
  const oldTask = task();
  assert.equal(oldTask.concernId, undefined);
  assert.deepEqual(validateSnapshot({ ...base, tasks: [oldTask] }), []);
  const linked = task({ concernId: 'symp-0001' });
  assert.deepEqual(validateSnapshot({ ...base, tasks: [linked] }), []);
  const bad = validateSnapshot({ ...base, tasks: [task({ concernId: 'x' })] });
  assert.equal(bad.length, 1, 'a malformed concern id is refused');
  const round = migrateSnapshotToV3(JSON.parse(JSON.stringify({ ...base, tasks: [linked] })));
  assert.deepEqual(round.tasks, [linked], 'export/import keeps concernId');
  /* An ancient backup has no concernId at all and still imports untouched. */
  const ancient = { ...base, tasks: [oldTask] };
  const migrated = migrateSnapshotToV3(JSON.parse(JSON.stringify(ancient)));
  assert.equal(migrated.tasks[0].concernId, undefined);
  assert.deepEqual(validateSnapshot(migrated), []);
  assert.ok(isValidId(linked.concernId));
});

test('linked care tasks are found, archived ones are not offered again', () => {
  const tasks = [
    task({ concernId: 'symp-0001' }),
    task({ id: 'task-0002', concernId: 'symp-0001', archivedAt: '2026-11-30T09:00:00.000Z' }),
    task({ id: 'task-0003', concernId: null }),
    task({ id: 'task-0004', concernId: 'symp-0002' }),
  ];
  assert.deepEqual(tasksForConcern(tasks, 'symp-0001').map((x) => x.id), ['task-0001']);
});

test('resolving only offers to archive the linked care tasks, never silently', () => {
  const actions = read('js', 'actions.js');
  const offer = actions.indexOf("t('symptom.archive_title')");
  const archive = actions.indexOf("putMany('tasks', linked.map((x) => ({ ...x, archivedAt: now })))");
  assert.ok(offer > 0, 'the offer exists');
  assert.ok(archive > offer, 'archiving happens after the offer');
  assert.match(actions.slice(offer, archive), /if \(ok\)/, 'and only after a yes');
  assert.equal(DICT.fr['symptom.archive_body'], 'Archiver aussi le soin\u00A0«\u202F{names}\u202F»\u202F?');
  assert.equal(DICT.fr['symptom.archive_keep'], 'Garder');
});

test('a visit lists open and recently resolved concerns of that Chon only', () => {
  const today = '2026-12-04';
  const symptoms = [
    concern(),
    concern({ id: 'symp-0002', title: 'Dents', status: 'resolved', resolvedAt: addDays(today, -10) + 'T09:00:00.000Z' }),
    concern({ id: 'symp-0003', title: 'Vieux souci', status: 'resolved', resolvedAt: addDays(today, -300) + 'T09:00:00.000Z' }),
    concern({ id: 'symp-0004', title: 'Nez sec', pigId: OTHER.id }),
  ];
  assert.deepEqual(visitConcerns(symptoms, PIG.id, today).map((s) => s.id), ['symp-0001', 'symp-0002']);
  assert.deepEqual(visitConcerns(symptoms, OTHER.id, today).map((s) => s.id), ['symp-0004']);
});

test('the visit sheet is locked on the Chon and prefills the concern', () => {
  setLocale('fr');
  const symptoms = [concern(), concern({ id: 'symp-0002', title: 'Dents', status: 'resolved', resolvedAt: todayISO() + 'T09:00:00.000Z' })];
  const html = visitFormHTML(PIG.id, [PIG, OTHER], null, true, symptoms, 'symp-0001');
  assert.doesNotMatch(html, /type="radio" name="pigId"/);
  assert.match(html, /<input type="hidden" name="pigId" value="pig-ophelia">/);
  assert.match(html, /<option value="symp-0001" selected>Œil qui coule<\/option>/);
  assert.match(html, /Dents · Réglé/, 'a recently resolved concern stays reachable');
  const row = vetRowHTML({ id: 'v-0001', pigId: PIG.id, date: '2026-12-01', reason: 'Contrôle', symptomId: 'symp-0001', cost: 40 }, PIG, 'Œil qui coule');
  assert.match(row, /Souci\u202F: Œil qui coule/);
});

test('both PDFs print the linked concern and the linked care', () => {
  const pdf = read('js', 'pdf.js');
  assert.match(pdf, /pdf\.concern_line/, 'the visit line names its concern');
  assert.match(pdf, /pdf\.linked_care/, 'the health section names the linked care');
  assert.match(pdf, /careByConcern/, 'per-Chon export groups care by concern');
  assert.match(pdf, /healthTasks/, 'family export carries the linked care too');
  assert.equal(DICT.fr['pdf.concern_line'], 'Souci\u202F: {title}');
  assert.equal(DICT.fr['pdf.linked_care'], 'Soin lié\u202F: {name} · {every}');
});

test('deleting a concern detaches its care tasks and visits instead of orphaning them', () => {
  const actions = read('js', 'actions.js');
  assert.match(actions, /tasks\.forEach\(\(x\) => s\.tasks\.put\(\{ \.\.\.x, concernId: null \}\)\)/);
  assert.match(actions, /visits\.forEach\(\(v\) => s\.visits\.put\(\{ \.\.\.v, symptomId: null \}\)\)/);
});

test('every new label exists in both languages', () => {
  const keys = [
    'pig.new_dossier', 'pig.no_dossiers', 'form.symptom.photo_optional',
    'form.symptom.notes', 'form.task.concern', 'form.task.no_concern',
    'care.for_concern', 'symptom.archive_title', 'symptom.archive_body',
    'symptom.archive_body_many', 'symptom.archive_ok', 'symptom.archive_keep',
    'symptom.actions.add_care', 'symptom.actions.add_visit',
    'symptom.visits_head', 'symptom.visit_count', 'symptom.no_visits',
    'symptom.care_head', 'symptom.no_care',
    'vet.concern', 'pdf.concern_line', 'pdf.linked_care', 'validate.invalid_concern_id',
  ];
  for (const key of keys) {
    assert.ok(DICT.fr[key] != null, `fr:${key}`);
    assert.ok(DICT.en[key] != null, `en:${key}`);
  }
  setLocale('fr');
  assert.match(DICT.fr['care.for_concern'], /^Pour\u202F: \{name\}$/);
  assert.match(DICT.en['care.for_concern'], /^For: \{name\}$/);
});
