/* Wheekly — unknown birthday
   A Chon can arrive without a date. The form says so with one plain checkbox,
   stores no date at all, and every screen that reads the age must cope without
   a NaN or a false "0 an". */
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

const { pigFormHTML } = await import('../js/forms.js');
const { ageLabel, validateSnapshot } = await import('../js/model.js');
const { setLocale } = await import('../js/i18n/index.js');
const { DICT } = await import('../js/i18n/dict.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

test('a new pig starts with an open date field and an unticked "Date inconnue"', () => {
  setLocale('fr');
  const html = pigFormHTML(null);
  assert.match(html, /<input type="checkbox" name="birthUnknown"\s*>/);
  assert.doesNotMatch(html, /name="birthUnknown" checked/);
  assert.match(html, /id="pig-birth"[^>]*name="birthdate"/);
  assert.doesNotMatch(html, /id="pig-birth"[^>]*disabled/);
  assert.equal(DICT.fr['form.pig.birth_unknown'], 'Date inconnue');
  assert.equal(DICT.en['form.pig.birth_unknown'], 'Date unknown');
});

test('editing a pig with a birthdate keeps it and leaves the box unticked', () => {
  setLocale('fr');
  const html = pigFormHTML({ id: 'p1', name: 'Moka', birthdate: '2024-03-02', notes: '' });
  assert.match(html, /value="2024-03-02"/);
  assert.doesNotMatch(html, /name="birthUnknown" checked/);
  assert.doesNotMatch(html, /id="pig-birth"[^>]*disabled/);
});

test('editing a pig without one shows "Date inconnue" ticked and the field disabled', () => {
  setLocale('fr');
  const html = pigFormHTML({ id: 'p1', name: 'Moka', birthdate: null, notes: '' });
  assert.match(html, /name="birthUnknown" checked/);
  assert.match(html, /id="pig-birth"[^>]*disabled/);
  assert.doesNotMatch(html, /value="\d{4}-\d{2}-\d{2}"/, 'no invented date');
});

test('the save path stores null for an unknown date and validates a real one', () => {
  const actions = read('js', 'actions.js');
  assert.match(actions, /birthdate: fd\.get\('birthUnknown'\) \? null : \(isValidISODate\(String\(fd\.get\('birthdate'\)/);
});

test('ageLabel returns null without a date, never NaN or 0 an', () => {
  setLocale('fr');
  assert.equal(ageLabel(null), null);
  assert.equal(ageLabel(undefined), null);
  assert.equal(ageLabel(''), null);
  assert.equal(ageLabel('2024-03-02', new Date(2026, 5, 2)), '2 ans 3 mois');
  setLocale('en');
  assert.equal(ageLabel(null), null);
});

test('only the pig page names the unknown age, the list cards do not', () => {
  const pig = read('js', 'views', 'pig.js');
  const pigs = read('js', 'views', 'pigs.js');
  assert.match(pig, /age \|\| t\('pig\.age_unknown'\)/);
  assert.doesNotMatch(pigs, /ageLabel|age_unknown/, 'no age on the cards');
});

test('the PDF never prints a birthday line for a pig without a date', () => {
  const pdf = read('js', 'pdf.js');
  assert.match(pdf, /data\.pig\.birthdate \? t\('pdf\.born'/);
  assert.match(pdf, /ageLabel\(data\.pig\.birthdate\)/);
});

test('a backup with no birthdate, null or a real date all validate', () => {
  setLocale('fr');
  const base = { name: 'Moka', photo: null, notes: '' };
  const rows = [
    { id: 'pig-0001', ...base, birthdate: null },
    { id: 'pig-0002', ...base },
    { id: 'pig-0003', ...base, birthdate: '2023-05-04' },
  ];
  const errors = validateSnapshot({ pigs: rows, weights: [], tasks: [], logs: [], symptoms: [], photos: [], visits: [] });
  assert.deepEqual(errors, []);
});
