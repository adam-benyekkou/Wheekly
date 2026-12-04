/* Wheekly — forms opened from a Chon's page are already for that Chon.
   The picker must be absent from the DOM (not hidden), the pigId field must
   still carry the right id, and a form opened outside a Chon keeps the picker.
   pig.js is also guarded against a second add button on a tab and against the
   diagnosis notice box Adam removed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/* forms.js pulls ui.js, which wires document listeners at import time.
   A document stub is enough: the tests only render markup strings. */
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

const { symptomFormHTML, visitFormHTML, taskFormHTML } = await import('../js/forms.js');
const { setLocale } = await import('../js/i18n/index.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

const PIGS = [
  { id: 'p-morticia', name: 'Morticia' },
  { id: 'p-ophelia', name: 'Ophélia' },
];

test('a dossier opened from a Chon page asks no Chon and carries its pigId', () => {
  setLocale('fr');
  const html = symptomFormHTML('p-ophelia', PIGS, null, true);
  assert.doesNotMatch(html, /class="pig-checks"/, 'no radio list in the DOM');
  assert.doesNotMatch(html, /type="radio" name="pigId"/, 'no Chon radio at all');
  assert.match(html, /<input type="hidden" name="pigId" value="p-ophelia">/);
  assert.match(html, /data-pig="p-ophelia"/);
  assert.match(html, /Ophélia/, 'the Chon is still named at the top');
});

test('a dossier opened outside a Chon keeps the picker', () => {
  setLocale('fr');
  const html = symptomFormHTML('', PIGS, null, false);
  assert.match(html, /class="pig-checks"/);
  assert.match(html, /type="radio" name="pigId" value="p-morticia"/);
  assert.match(html, /type="radio" name="pigId" value="p-ophelia"/);
  assert.doesNotMatch(html, /<input type="hidden" name="pigId"/);
});

test('a vet visit opened from a Chon page asks no Chon either', () => {
  setLocale('fr');
  const html = visitFormHTML('p-morticia', PIGS, null, true);
  assert.doesNotMatch(html, /class="pig-checks"/);
  assert.doesNotMatch(html, /type="radio" name="pigId"/);
  assert.match(html, /<input type="hidden" name="pigId" value="p-morticia">/);
  assert.match(html, /Morticia/);
});

test('a vet visit opened outside a Chon keeps the picker', () => {
  setLocale('fr');
  const html = visitFormHTML('', PIGS, null, false);
  assert.match(html, /class="pig-checks"/);
  assert.match(html, /type="radio" name="pigId"/);
});

test('a care task created from a Chon page is scoped to that Chon, without the picker', () => {
  setLocale('fr');
  const html = taskFormHTML(null, PIGS, PIGS[0]);
  assert.doesNotMatch(html, /type="radio" name="scope"/, 'no scope question');
  assert.doesNotMatch(html, /type="checkbox" name="pigIds"/, 'no Chon checkboxes');
  assert.doesNotMatch(html, /id="task-pigs-field"/);
  assert.match(html, /<input type="hidden" name="scope" value="pigs">/);
  assert.match(html, /<input type="hidden" name="pigIds" value="p-morticia">/);
});

test('a care task created away from a Chon keeps the full scope form', () => {
  setLocale('fr');
  const html = taskFormHTML(null, PIGS, null);
  assert.match(html, /type="radio" name="scope"/);
  assert.match(html, /type="checkbox" name="pigIds"/);
});

test('each Chon page tab has exactly one add button', () => {
  const pig = read('js', 'views', 'pig.js');
  const count = (action) => (pig.match(new RegExp(`data-action="${action}"`, 'g')) || []).length;
  /* The vet tab now has one combined add button: it opens a sheet offering
     "Noter une visite" / "Ajouter un rendez-vous", so no second add button. */
  assert.equal(count('open-add-veto-sheet'), 1, 'one vet add button, the styled bottom one');
  assert.equal(count('open-visit-form'), 0, 'the visit form is reached through the sheet');
  assert.equal(count('open-symptom-form'), 1, 'one dossier button');
  assert.equal(count('open-task-form'), 1, 'one care task button');
  const addBtns = (pig.match(/class="[^"]*add-btn/g) || []).length;
  assert.ok(addBtns <= 1, `at most one .add-btn (found ${addBtns})`);
});

test('the diagnosis notice box and its key are gone', () => {
  const pig = read('js', 'views', 'pig.js');
  const dict = read('js', 'i18n', 'dict.js');
  assert.doesNotMatch(pig, /class="notice"/);
  assert.doesNotMatch(dict, /'pig\.notice'/);
  assert.doesNotMatch(dict, /garde une trace, pas un diagnostic\. Si quelque chose/);
});
