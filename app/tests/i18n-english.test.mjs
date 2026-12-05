/* Wheekly — l'anglais à l'écran (the mirror of i18n-french.test.mjs)
   English is the app's default language now, so it gets the same guards the
   French UI has always had: no French left in it, real English typography,
   and the shipped shell (html, manifest, offline page, service worker) speaks
   English first. lang-boot.js is checked by running it, because "no lang jump
   before the first paint" is exactly the kind of promise that rots silently. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

import { DICT } from '../js/i18n/dict.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

/* Unambiguous French words only: "date", "notes", "photo", "on", "or", "son"
   and friends are also English and would make the guard cry wolf. */
const FRENCH = `le les une des dans avec pour sur pas tout tous toute toutes cette ces
  qui que aux votre vous nous être soins pesée pesées réglages sauvegarde semaine
  semaines véto toujours rien aussi très peut doit déjà encore alors donc entre
  vers chez sans sous leur leurs notre ton tes mon mes jour jours aujourd demain
  cochon cochons chon chons français anglais anniversaire rendez-vous carnet
  accueil choupi santé boîte`.split(/\s+/).filter(Boolean);

/* Names and formats the product may show in English. */
const ALLOWED_NAMES = new Set([
  'Wheekly', 'Wheek', 'Français', 'Google', 'Drive', 'iCloud', 'iPhone',
  'Android', 'PDF', 'JSON', 'JPEG', 'PNG', 'WebP', 'JavaScript', 'Safari',
  'EUR', 'USD', 'GBP', 'CHF', 'CAD', 'Chon',
]);

const enEntries = () => Object.entries(DICT.en).flatMap(([key, value]) => (
  typeof value === 'string'
    ? [[key, value]]
    : Object.entries(value).map(([form, text]) => [`${key}.${form}`, text])
));

test('the English dictionary contains no common French word', () => {
  const found = [];
  for (const [key, text] of enEntries()) {
    for (const word of text.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]*/g) || []) {
      if (ALLOWED_NAMES.has(word)) continue;
      if (FRENCH.includes(word.toLowerCase())) found.push(`${key}: “${word}”`);
    }
  }
  assert.deepEqual(found, [], `French left in the English UI:\n${found.join('\n')}`);
});

/* English is not the translation of the French nickname: the animal is a pig
   in the UI, and « Chon » never leaks. */
test('the English UI says pig, never Chon', () => {
  const problems = [];
  for (const [key, text] of enEntries()) {
    if (/chon|cochon/i.test(text)) problems.push(`${key}: ${text}`);
  }
  assert.deepEqual(problems, []);
});

test('every English key is filled, with one/other on plurals', () => {
  const problems = [];
  for (const [key, value] of Object.entries(DICT.en)) {
    if (typeof value === 'string') {
      if (!value.trim()) problems.push(`${key}: empty`);
      if (/\s{2,}/.test(value)) problems.push(`${key}: double space`);
    } else if (!value.one || !value.other) {
      problems.push(`${key}: needs one/other`);
    }
  }
  assert.deepEqual(problems, []);
});

test('the English UI uses English typography', () => {
  const problems = [];
  for (const [key, text] of enEntries()) {
    if (/[\u00A0\u202F]/.test(text)) problems.push(`${key}: French no-break space`);
    if (/ [;:!?]/.test(text)) problems.push(`${key}: space before punctuation`);
    if (/'/.test(text)) problems.push(`${key}: straight apostrophe instead of ’`);
    if (/"/.test(text)) problems.push(`${key}: straight double quotes`);
    if (text.includes('...')) problems.push(`${key}: three dots instead of …`);
  }
  assert.deepEqual(problems, [], `English typography:\n${problems.join('\n')}`);
});

test('the static shell ships English first', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="en-GB">/);
  assert.match(html, /<title>Wheekly, the health log for guinea pigs<\/title>/);
  assert.match(html, /<meta name="description" content="Wheekly keeps your guinea pigs’/);
  assert.doesNotMatch(html, /Aller au contenu|Navigation principale|Réglages|Restaurer une sauvegarde/);
  /* The language is on <html> before the first paint. */
  assert.match(html, /<script src="\.\/js\/lang-boot\.js"><\/script>/);
});

test('the manifest, the offline page and the service worker are English', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.lang, 'en');
  assert.equal(manifest.name, 'Wheekly', 'the native splash shows the brand alone');
  assert.match(manifest.description, /weigh-ins/);
  assert.deepEqual(manifest.shortcuts.map((s) => s.name), ['Weigh', 'Care']);
  assert.doesNotMatch(JSON.stringify(manifest), /Peser|Soins|carnet|pesées/);

  const offline = read('offline.html');
  assert.match(offline, /<html lang="en-GB">/);
  assert.match(offline, /<title>Offline · Wheekly<\/title>/);
  assert.ok(offline.indexOf('data-lang-block="en">') < offline.indexOf('data-lang-block="fr" lang="fr">'),
    'English comes first, French is the fallback block');
  assert.match(offline, /<script src="\.\/js\/lang-boot\.js"><\/script>/);

  const sw = read('sw.js');
  const fallback = sw.slice(sw.indexOf("new Response('Wheekly"));
  assert.ok(fallback.indexOf('Wheekly is offline') < fallback.indexOf('Wheekly est hors ligne'),
    'the offline message starts in English');
  assert.match(sw, /'\.\/js\/lang-boot\.js',/);
});

test('lang-boot puts the right lang on <html> before the first paint', () => {
  const code = read('js', 'lang-boot.js');
  const run = (saved, languages) => {
    const root = { lang: 'x', setAttribute(name, value) { this[name] = value; } };
    const localStorage = {
      getItem: (k) => (k === 'wheekly.lang' ? saved : null),
    };
    const document = { documentElement: root };
    const navigator = { languages, language: languages[0] };
    vm.runInNewContext(code, { document, localStorage, navigator });
    return { lang: root.lang, dataLang: root['data-lang'] };
  };
  assert.deepEqual(run(null, ['fr-FR']), { lang: 'en-GB', dataLang: 'en' },
    'nothing stored: English, even on a French phone');
  assert.deepEqual(run('en', ['fr-FR']), { lang: 'en-GB', dataLang: 'en' });
  assert.deepEqual(run('fr', ['en-US']), { lang: 'fr-FR', dataLang: 'fr' },
    'a saved French preference is respected before render');
  assert.deepEqual(run('system', ['fr-FR']), { lang: 'fr-FR', dataLang: 'fr' },
    'the explicit system choice still follows the phone');
  assert.deepEqual(run('system', ['en-US']), { lang: 'en-GB', dataLang: 'en' });
});

test('export file names are English by default, the old French names still exist', async () => {
  const { packageFileName, readmeName } = await import('../js/package.js');
  const { calendarFileName } = await import('../js/ics.js');
  assert.equal(packageFileName('2026-12-05', 'en'), 'wheekly-backup-2026-12-05.zip');
  assert.equal(packageFileName('2026-12-05', 'fr'), 'wheekly-sauvegarde-2026-12-05.zip');
  assert.equal(readmeName('en'), 'README.txt');
  assert.equal(readmeName('fr'), 'LISEZMOI.txt');
  assert.equal(calendarFileName('2026-03-01', 'en'), 'wheekly-calendar-2026-03-01.ics');
  assert.equal(calendarFileName('2026-03-01', 'fr'), 'wheekly-calendrier-2026-03-01.ics');
  /* Import never reads the name: a ZIP is a ZIP, a JSON a JSON. */
  const backup = read('js', 'backup.js');
  assert.match(backup, /\\\.zip\$/);
  assert.match(backup, /JSON\.parse/);
});

test('no payment, price or future-feature promise in either language', () => {
  /* The app is free and stays free; nothing is sold, and nothing promises a
     sync or a feature that does not exist yet. "Google Drive" is allowed only
     as a share target for the backup file, never as a sync. */
  const banned = /synchro|Google Drive sync|sync your|viendra plus tard|will come later|coming soon|bientôt disponible|premium|abonnement|subscription|free plan|prix|price|€|\$\d/i;
  const problems = [];
  for (const lang of ['fr', 'en']) {
    for (const [key, value] of Object.entries(DICT[lang])) {
      const texts = typeof value === 'string' ? [value] : Object.values(value);
      for (const text of texts) {
        if (banned.test(text)) problems.push(`${lang}:${key}: ${text}`);
      }
    }
  }
  assert.deepEqual(problems, []);
  assert.doesNotMatch(DICT.fr['settings.about_body'], /Drive|plus tard/);
  assert.doesNotMatch(DICT.en['settings.about_body'], /Drive|later/);
});
