/* Wheekly — le français à l'écran
   Two guards the key-parity test cannot give:
     1. the French dictionary never ships an English word (a short stop list,
        with the proper names the product is allowed to show);
     2. the JS never hardcodes a user-facing label outside t().
   Both are heuristics on purpose: they catch the regressions this project has
   already seen, without pretending to parse JavaScript. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { DICT } from '../js/i18n/dict.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');

/* Unambiguous English words only: "date", "notes", "photo", "palette",
   "stable" and friends are also French and would make the guard cry wolf. */
const ENGLISH = `the and your you with for this that from are was were have has
  will would should could add save delete cancel settings home next done today
  week month year open close new all more less edit light dark follow system
  custom language backup restore pig pigs care weight weigh vet visit visits
  invoice cost treatment history loading failed invalid missing empty none ok
  yes show hide view details manage profile birthday born age unknown late soon
  later paused archived resolved entry entries check remove update upload
  download share install storage cream lavender apricot dusk cloud app cache mvp`
  .split(/\s+/).filter(Boolean);

/* Names and formats the product may show in French. */
const ALLOWED_NAMES = new Set([
  'Wheekly', 'Wheek', 'English', 'Google', 'Drive', 'iCloud', 'iPhone',
  'Android', 'PDF', 'JSON', 'JPEG', 'PNG', 'WebP', 'JavaScript', 'Safari',
  'EUR', 'USD', 'GBP', 'CHF', 'CAD',
]);

function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return jsFiles(full);
    return name.endsWith('.js') ? [full] : [];
  });
}

const frEntries = () => Object.entries(DICT.fr).flatMap(([key, value]) => (
  typeof value === 'string'
    ? [[key, value]]
    : Object.entries(value).map(([form, text]) => [`${key}.${form}`, text])
));

test('the French dictionary contains no common English word', () => {
  const found = [];
  for (const [key, text] of frEntries()) {
    for (const word of text.match(/[A-Za-z][A-Za-z'’-]*/g) || []) {
      if (ALLOWED_NAMES.has(word)) continue;
      if (ENGLISH.includes(word.toLowerCase())) found.push(`${key}: “${word}”`);
    }
  }
  assert.deepEqual(found, [], `English left in the French UI:\n${found.join('\n')}`);
});

/* The household animal is a « Chon », written like a name: capital C even
   mid-sentence. « cochon d’Inde » stays: that is the species, named in the
   title and the about text. */
test('the French UI says « Chon », never « cochon », outside the species', () => {
  const problems = [];
  const species = /cochons?\s+d[’']Inde/gi;
  for (const [key, text] of frEntries()) {
    if (/cochon/i.test(text.replace(species, ''))) problems.push(`${key}: ${text}`);
  }
  assert.deepEqual(problems, []);
});

test('the French UI always capitalises « Chon » and « Chons »', () => {
  const problems = [];
  const species = /cochons?\s+d[’']Inde/gi;
  for (const [key, text] of frEntries()) {
    /* \bchons?\b without the i flag only matches the lowercase spellings. */
    for (const word of text.replace(species, '').match(/\bchons?\b/g) || []) {
      problems.push(`${key}: “${word}” in ${text}`);
    }
  }
  assert.deepEqual(problems, [], `lowercase Chon in the French UI:\n${problems.join('\n')}`);
});

test('the French UI uses French typography', () => {
  const problems = [];
  for (const [key, text] of frEntries()) {
    if (text.includes("'")) problems.push(`${key}: straight apostrophe`);
    if (/ [;:!?»]/.test(text)) problems.push(`${key}: regular space before punctuation`);
    if (/« /.test(text)) problems.push(`${key}: regular space after «`);
    if (text.includes('...')) problems.push(`${key}: three dots instead of …`);
    if (/"[^"]+"/.test(text)) problems.push(`${key}: straight double quotes`);
  }
  assert.deepEqual(problems, []);
});

test('no user-facing label is hardcoded in the JS outside t()', () => {
  const problems = [];
  const assignment = /\b(?:textContent|innerText|placeholder|title)\s*=\s*(['"`])((?:(?!\1).){2,})\1/g;
  const attribute = /setAttribute\(\s*['"](aria-label|title|placeholder|alt)['"]\s*,\s*(['"`])((?:(?!\2).){2,})\2/g;
  const markup = /\b(aria-label|placeholder|title|alt)="([^"${]{2,})"/g;
  const toast = /\btoast\(\s*(['"`])((?:(?!\1).){2,})\1/g;
  const literalOk = (value) => value.startsWith('${')
    || !/[A-Za-zÀ-ÿ]/.test(value)
    || /^(?:button|checkbox|file|number|text|date|color|radio|0(?:\.00)?|9\+|g)$/.test(value);

  for (const file of jsFiles(join(appDir, 'js'))) {
    if (file.endsWith('i18n/dict.js')) continue;
    const code = readFileSync(file, 'utf8');
    const lineOf = (index) => code.slice(0, index).split('\n').length;
    const report = (name, value, index) => {
      if (!literalOk(value)) problems.push(`${file}:${lineOf(index)} ${name}: ${JSON.stringify(value)}`);
    };
    for (const match of code.matchAll(assignment)) report('assignment', match[2], match.index);
    for (const match of code.matchAll(attribute)) report('attribute', match[3], match.index);
    for (const match of code.matchAll(markup)) report('markup', match[2], match.index);
    for (const match of code.matchAll(toast)) report('toast', match[2], match.index);
  }
  assert.deepEqual(problems, [], `hardcoded UI strings:\n${problems.join('\n')}`);
});

test('a refused backup says “nothing was changed” exactly once', () => {
  /* importBackup appends backup.unchanged to every validation message through
     refusalToast, so no key may carry the clause itself: the person would read
     it twice (“…Rien n’a été modifié.. Rien n’a été modifié.”). */
  const carries = (text) => {
    const t = String(text);
    return /Rien n’a été modifié|Nothing was changed/.test(t);
  };
  for (const lang of ['fr', 'en']) {
    for (const key of Object.keys(DICT[lang])) {
      if (key === 'backup.unchanged') continue;
      if (key === 'toast.package_failed') continue; /* its own sentence, never joined */
      assert.equal(carries(DICT[lang][key]), false, `${lang}:${key} must not repeat the clause`);
    }
  }
  const fr = `${DICT.fr['backup.too_new']}. ${DICT.fr['backup.unchanged']}`;
  const en = `${DICT.en['backup.too_new']}. ${DICT.en['backup.unchanged']}`;
  assert.equal((fr.match(/Rien n’a été modifié/g) || []).length, 1, fr);
  assert.equal((en.match(/Nothing was changed/g) || []).length, 1, en);
  assert.equal((fr.match(/lit jusqu’à la v/g) || []).length, 1, fr);
  assert.equal((en.match(/reads up to v/g) || []).length, 1, en);
});
