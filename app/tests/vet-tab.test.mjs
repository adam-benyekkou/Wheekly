/* Wheekly — the Véto tab
   One list for every visit of the family, and settings behind a gear. Static
   checks on the shell plus the pure list helpers: grouping by year, year
   totals, the per-Chon filter, and one add button. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/* forms.js and views/vet.js pull ui.js, which wires document listeners at
   import time. A stub is enough: these tests only render markup strings. */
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

const { DICT } = await import('../js/i18n/dict.js');
const { setLocale } = await import('../js/i18n/index.js');
const { visitFormHTML, addVetoSheetHTML } = await import('../js/forms.js');
const { vetVisitsFor, vetYears, vetTotal, vetRowHTML, vetListHTML, vetFilterHTML } = await import('../js/views/vet.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

const PIGS = [
  { id: 'pig-a', name: 'Choupi', photo: null },
  { id: 'pig-b', name: 'Mochi', photo: null },
];
const PIG_BY_ID = new Map(PIGS.map((p) => [p.id, p]));
const VISITS = [
  { id: 'v1', pigId: 'pig-a', date: '2026-11-20', reason: 'Griffes', cost: 40 },
  { id: 'v2', pigId: 'pig-b', date: '2026-03-02', reason: 'Contrôle', cost: 60, invoice: {} },
  { id: 'v3', pigId: 'pig-a', date: '2025-12-24', reason: 'Dents', cost: 90 },
  { id: 'v4', pigId: 'pig-b', date: '2026-11-25', reason: 'Contrôle', cost: 20.5, invoice: {} },
];


/* The app now defaults to English; these assertions are about the French UI. */
setLocale('fr');
test('the tab bar has five tabs and no settings tab', () => {
  const html = read('index.html');
  const tabs = [...html.matchAll(/data-tab="([\w-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['home', 'pigs', 'weigh', 'care', 'vet']);
  assert.doesNotMatch(html, /data-tab="settings"/, 'settings are not a tab any more');
  assert.match(html, /href="#\/vet" data-tab="vet"/);
  assert.match(html, /data-i18n="app\.tab\.vet"/);
  assert.doesNotMatch(html, /app\.tab\.more/, 'the old “Plus” label is gone');
  assert.equal(DICT.fr['app.tab.more'], undefined, 'no dead “Plus” key in French');
  assert.equal(DICT.en['app.tab.more'], undefined, 'no dead “Plus” key in English');
  assert.equal(DICT.fr['app.tab.vet'], 'Véto');
  assert.equal(DICT.en['app.tab.vet'], 'Vet');
});

test('the gear opens Settings from every screen, at 48 px', () => {
  const html = read('index.html');
  assert.match(html, /id="settings-cog"[^>]*data-action="open-settings"/);
  assert.match(html, /data-i18n-aria="app\.settings"/);
  assert.equal(DICT.fr['app.settings'], 'Réglages');
  const css = read('app.css');
  assert.match(css, /\.cog-btn\{/, 'the gear has its own rule');
  assert.match(css, /\.icon-btn\{[^}]*width:48px[^}]*height:48px/, '48 × 48 target');
  const main = read('js', 'main.js');
  assert.match(main, /case 'open-settings'/);
  assert.match(main, /cog\.hidden = parts\[0\] === 'settings'/, 'hidden on Settings itself');
});

test('the vet route is wired and highlights the Véto tab', () => {
  const main = read('js', 'main.js');
  assert.match(main, /case 'vet': html = await viewVet\(\); tab = 'vet';/);
  assert.match(main, /import \{ viewVet, applyVetFilter, expandVetYear \} from '\.\/views\/vet\.js'/);
  assert.match(read('sw.js'), /'\.\/js\/views\/vet\.js'/, 'cached by the service worker');
});

test('visits are newest first, grouped by year, with the year total', () => {
  const years = vetYears(VISITS);
  assert.deepEqual(years.map((y) => y.year), ['2026', '2025']);
  assert.deepEqual(years[0].visits.map((v) => v.id), ['v4', 'v1', 'v2']);
  assert.equal(years[0].total, 120.5);
  assert.equal(years[1].total, 90);
  assert.equal(vetTotal(VISITS), 210.5);
  assert.deepEqual(VISITS.map((v) => v.id), ['v1', 'v2', 'v3', 'v4'], 'the input is never reordered');
});

test('the filter keeps one Chon’s visits, and “Tous” keeps them all', () => {
  assert.deepEqual(vetVisitsFor(VISITS, 'pig-a').map((v) => v.id), ['v1', 'v3']);
  assert.deepEqual(vetVisitsFor(VISITS, 'pig-b').map((v) => v.id), ['v4', 'v2']);
  assert.equal(vetVisitsFor(VISITS, '').length, 4);
  assert.equal(vetYears(vetVisitsFor(VISITS, 'pig-a')).reduce((n, y) => n + y.total, 0), 130);
});

test('a row carries the date, the Chon, the reason, the money and the invoice', () => {
  setLocale('fr');
  const row = vetRowHTML(VISITS[3], PIG_BY_ID.get('pig-b'));
  assert.match(row, /data-action="edit-visit" data-visit="v4"/);
  assert.match(row, /Mochi/);
  assert.match(row, /Contrôle/);
  assert.match(row, /25 nov\./);
  assert.match(row, /€/);
  assert.match(row, /vet-attach/, 'the invoice marker');
  const plain = vetRowHTML(VISITS[0], PIG_BY_ID.get('pig-a'));
  assert.doesNotMatch(plain, /vet-attach/);
  assert.equal(DICT.fr['vet.invoice'], 'Facture');
  setLocale('en');
  assert.match(vetRowHTML(VISITS[3], PIG_BY_ID.get('pig-b')), /\$/);
  setLocale('fr');
});

test('the list shows every year with its own total', () => {
  setLocale('fr');
  const html = vetListHTML(VISITS, PIG_BY_ID, new Map(), { today: '2026-12-05' });
  assert.equal((html.match(/class="vet-year"/g) || []).length, 2);
  assert.match(html, /<h2>2026<\/h2>/);
  assert.match(html, /<h2>2025<\/h2>/);
  assert.equal((html.match(/class="vet-item"/g) || []).length, 4);
  const total2025 = DICT.fr['vet.year_total'].replace('{money}', '').trim();
  assert.ok(html.includes(total2025), 'the year total label is printed');
});

test('the chips start on “Tous” and name each Chon', () => {
  setLocale('fr');
  const chips = vetFilterHTML(PIGS);
  assert.match(chips, /data-pig="" aria-pressed="true">\s*<span>Tous<\/span>/);
  assert.match(chips, /data-pig="pig-a" aria-pressed="false"/);
  assert.match(chips, /Choupi/);
  assert.equal(DICT.fr['vet.all'], 'Tous');
});

test('one add button on the screen, with the Chon picker', () => {
  const vet = read('js', 'views', 'vet.js');
  /* One full-width add button, which opens a sheet with the two choices. */
  assert.equal((vet.match(/data-action="open-add-veto-sheet"/g) || []).length, 1, 'a single add button');
  assert.doesNotMatch(vet, /data-action="open-visit-form"/, 'the visit sheet is one tap behind the button');
  assert.doesNotMatch(vet, /data-action="add-appointment"/, 'no second add button on the family screen');
  assert.doesNotMatch(vet, /data-action="open-add-veto-sheet" data-pig=/, 'no Chon forced from the family screen');
  const sheet = addVetoSheetHTML();
  assert.match(sheet, /data-action="add-appointment"/);
  assert.match(sheet, /data-action="open-visit-form"/);
  /* Launched from Véto, the form asks which Chon: radio rows with the face. */
  const form = visitFormHTML('', PIGS);
  assert.match(form, /name="pigId"/);
  assert.match(form, /class="pig-checks" role="radiogroup"/);
  /* From a Chon's page the answer is already known: no picker in the DOM. */
  const locked = visitFormHTML('pig-a', PIGS, null, true);
  assert.doesNotMatch(locked, /type="radio" name="pigId"/);
  assert.match(locked, /class="pig-locked"/);
  /* Editing an existing visit never asks either: it already has its Chon. */
  const edit = visitFormHTML('pig-a', PIGS, { id: 'v1', pigId: 'pig-a', date: '2026-11-20', reason: 'Griffes', cost: 40 });
  assert.doesNotMatch(edit, /type="radio" name="pigId"/);
  assert.match(edit, /<input type="hidden" name="pigId" value="pig-a">/);
  assert.match(edit, /data-action="delete-visit"/, 'the sheet still deletes');
});

test('the family PDF export is offered and the per-Chon one stays', () => {
  const vet = read('js', 'views', 'vet.js');
  assert.match(vet, /data-action="export-vet-pdf"/);
  const main = read('js', 'main.js');
  assert.match(main, /case 'export-vet-pdf': await exportVetPdf\(\);/);
  assert.match(main, /case 'export-pdf': await exportPigPdf\(id\.pig\);/, 'the Chon page keeps its own export');
  const pdf = read('js', 'pdf.js');
  assert.match(pdf, /export async function exportVetPdf\(\)/);
  assert.match(pdf, /doc\.save\(`wheekly-vet-/);
});

test('Settings keep their content and grow a clear way back', () => {
  const settings = read('js', 'views', 'settings.js');
  for (const action of ['export-backup', 'pick-import', 'reset-data', 'set-lang', 'set-palette']) {
    assert.match(settings, new RegExp(`data-action="${action}"`), `${action} is still there`);
  }
  assert.match(settings, /id="currency-select"/);
  assert.match(settings, /data-action="settings-back"/);
  assert.equal(DICT.fr['settings.back'], 'Retour');
  /* Browser back is the same gesture: the gear only pushed a hash route. */
  assert.match(read('js', 'main.js'), /if \(history\.length > 1\) history\.back\(\);/);
});

test('the vet styles keep 48 px targets and wrap instead of overflowing', () => {
  const css = read('app.css');
  assert.match(css, /\.vet-chip\{[^}]*min-height:48px/);
  assert.match(css, /\.vet-item\{[^}]*min-height:64px/);
  assert.match(css, /\.vet-filter\{[^}]*overflow-x:auto/, 'the chips scroll sideways, the page does not');
  assert.match(css, /\.tabbar a\{[^}]*font-size:min\(\.78rem,14px\)/, 'labels stay capped under large text');
});
