/* Wheekly — i18n layer
   The dictionary must stay complete in both languages, every key used in the
   app must exist, French plurals and formats must be right, and an old
   English backup must read in French without touching what the person typed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { DICT } from '../js/i18n/dict.js';
import { t, setLocale, setLang, getLocale, getLangPref, hasLangPref, resolveLang, localeTag, keysOf } from '../js/i18n/index.js';
import {
  fmtDate, fmtShort, fmtGrams, fmtMoney, ageLabel,
  taskTitle, migrateTaskNames, taskKeyForName, validateSnapshot,
} from '../js/model.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');

function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return jsFiles(full);
    return name.endsWith('.js') ? [full] : [];
  });
}

test('French and English expose exactly the same keys', () => {
  const fr = keysOf('fr');
  const en = keysOf('en');
  assert.deepEqual([...en].sort(), [...fr].sort());
  assert.ok(fr.length > 400, `${fr.length} keys`);
});

test('every dictionary entry is a non-empty string or a plural object', () => {
  for (const lang of ['fr', 'en']) {
    for (const [key, value] of Object.entries(DICT[lang])) {
      if (typeof value === 'string') {
        assert.ok(value.trim().length > 0, `${lang}:${key} is empty`);
      } else {
        assert.ok(value.one && value.other, `${lang}:${key} needs one/other`);
      }
    }
  }
});

test('every literal t() key used in app/js exists in both languages', () => {
  const used = new Set();
  const literal = /\bt\(\s*'([a-zA-Z][\w.-]*)'/g;
  for (const file of jsFiles(join(appDir, 'js'))) {
    const code = readFileSync(file, 'utf8');
    for (const match of code.matchAll(literal)) {
      if (match[1].endsWith('.')) continue; /* prefix built at runtime (icon., settings.lang.) */
      used.add(match[1]);
    }
  }
  assert.ok(used.size > 40, `${used.size} literal keys used`);
  const missing = [];
  for (const key of used) {
    if (DICT.fr[key] == null) missing.push(`fr:${key}`);
    if (DICT.en[key] == null) missing.push(`en:${key}`);
  }
  assert.deepEqual(missing, []);
});

test('every data-i18n key in the static shell exists', () => {
  const html = readFileSync(join(appDir, 'index.html'), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-aria)?="([\w.-]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 8, `${keys.length} static keys`);
  for (const key of keys) assert.ok(DICT.fr[key], `fr:${key}`);
});

test('English is the default, whatever the phone language is', () => {
  /* Node exposes an en-US navigator here: the default must not depend on it. */
  assert.equal(getLangPref(), 'en', 'no stored preference means English');
  assert.equal(hasLangPref(), false, 'nothing was chosen');
  assert.equal(resolveLang('fr'), 'fr');
  assert.equal(resolveLang('en'), 'en');
  assert.match(resolveLang('system'), /^(fr|en)$/);
  setLocale(null);
  assert.equal(getLocale(), 'en');
  assert.equal(localeTag(), 'en-GB');
});

test('a saved French preference wins on any phone language', () => {
  const store = new Map([['wheekly.lang', 'fr']]);
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try {
    assert.equal(getLangPref(), 'fr');
    assert.equal(hasLangPref(), true);
    assert.equal(resolveLang(), 'fr');
    assert.equal(localeTag(resolveLang()), 'fr-FR');
    /* The stored preference is never rewritten by a default read. */
    assert.equal(store.get('wheekly.lang'), 'fr');
    assert.equal(setLang('system'), resolveLang('system'));
  } finally {
    delete globalThis.localStorage;
    setLocale('fr');
  }
});

test('a stored preference wins and en switches every label', () => {
  setLocale('en');
  assert.equal(getLocale(), 'en');
  assert.equal(localeTag(), 'en-GB');
  assert.equal(t('app.tab.pigs'), 'Pigs');
  setLocale('fr');
  assert.equal(t('app.tab.pigs'), 'Chons');
});

test('French plurals: 0 and 1 singular, 2 and more plural', () => {
  setLocale('fr');
  assert.equal(t('care.days_late', { n: 0 }), '0 jour de retard');
  assert.equal(t('care.days_late', { n: 1 }), '1 jour de retard');
  assert.equal(t('care.days_late', { n: 2 }), '2 jours de retard');
  assert.equal(t('care.days_late', { n: 12 }), '12 jours de retard');
  assert.equal(t('every.n_week', { n: 1 }), 'chaque semaine');
  assert.equal(t('every.n_week', { n: 4 }), 'toutes les 4 semaines');
  assert.equal(t('age.months', { n: 1 }), '1 mois');
  assert.equal(t('age.months', { n: 7 }), '7 mois');
  /* Counts read "aucun" at zero, never "0 Chon"; « Chon » keeps its capital. */
  assert.equal(t('pigs.count', { n: 0 }), 'Aucun Chon dans la famille');
  assert.equal(t('pigs.count', { n: 1 }), '1 Chon dans la famille');
  assert.equal(t('pigs.count', { n: 4 }), '4 Chons dans la famille');
  assert.equal(t('settings.visit_count', { n: 0 }), 'aucune visite véto');
  assert.equal(t('alert.days_ago', { n: 1 }), 'il y a 1 jour');
  assert.equal(t('alert.days_ago', { n: 7 }), 'il y a 7 jours');
});

test('English plurals keep their own rule: 0 is plural', () => {
  setLocale('en');
  assert.equal(t('care.days_late', { n: 0 }), '0 days late');
  assert.equal(t('care.days_late', { n: 1 }), '1 day late');
  assert.equal(t('care.days_late', { n: 3 }), '3 days late');
  setLocale('fr');
});

test('placeholders fall back to the key rather than showing undefined', () => {
  assert.equal(t('no.such.key.at.all'), 'no.such.key.at.all');
  assert.equal(t('home.last_weighed', { n: 3 }), 'Pesé il y a 3 jours');
});

test('dates and grams follow the active language', () => {
  setLocale('fr');
  assert.match(fmtDate('2026-01-12'), /janv\./);
  assert.match(fmtDate('2026-01-12'), /2026/);
  assert.match(fmtShort('2026-01-12'), /^12 janv\.$/);
  /* fr-FR groups thousands with a narrow no-break space. */
  assert.equal(fmtGrams(1250), '1\u202F250');
  assert.ok(fmtMoney(40, 'EUR').includes('€'));
  assert.equal(ageLabel('2023-01-01', new Date(2026, 3, 1)), '3 ans 3 mois');

  setLocale('en');
  assert.match(fmtDate('2026-01-12'), /Jan/);
  assert.equal(fmtGrams(1250), '1,250');
  assert.ok(fmtMoney(40, 'USD').includes('$'));
  assert.equal(ageLabel('2023-01-01', new Date(2026, 3, 1)), '3 y 3 mo');
  setLocale('fr');
});

/* ------------------------------------------------------------------ */
/* old backups: English default names, no stable key                   */
/* ------------------------------------------------------------------ */
const legacyBackupTasks = [
  { id: 'task-vit', name: 'Vitamin C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: ['pig-0001'], startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true, createdAt: '2026-11-01T08:00:00.000Z' },
  { id: 'task-nail', name: 'Nail trim', icon: 'scissors', every: { n: 4, unit: 'week' }, scope: 'pigs', pigIds: ['pig-0001'], startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true, createdAt: '2026-11-01T08:00:00.000Z' },
  { id: 'task-cage', name: 'Cage clean', icon: 'basket', every: { n: 1, unit: 'week' }, scope: 'household', pigIds: [], startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true, createdAt: '2026-11-01T08:00:00.000Z' },
  { id: 'task-own', name: 'Fresh hay', icon: 'leaf', every: { n: 1, unit: 'day' }, scope: 'pigs', pigIds: ['pig-0001'], startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: false, createdAt: '2026-11-01T08:00:00.000Z' },
];

test('an English default task gets a stable key and reads in French', () => {
  assert.equal(taskKeyForName('Vitamin C'), 'vitamin_c');
  assert.equal(taskKeyForName('Nail trim'), 'nail_trim');
  assert.equal(taskKeyForName('Fresh hay'), null);
  const migrated = migrateTaskNames(legacyBackupTasks);
  assert.equal(migrated[0].nameKey, 'vitamin_c');
  assert.equal(migrated[1].nameKey, 'nail_trim');
  assert.equal(migrated[2].nameKey, 'cage_clean');
  assert.equal(migrated[3].nameKey, undefined, 'a custom task keeps its own name');
  setLocale('fr');
  assert.equal(taskTitle(migrated[0]), 'Vitamine C');
  assert.equal(taskTitle(migrated[1]), 'Griffes');
  assert.equal(taskTitle(migrated[2]), 'Cage');
  assert.equal(taskTitle(migrated[3]), 'Fresh hay', 'user text is never translated');
  setLocale('en');
  assert.equal(taskTitle(migrated[0]), 'Vitamin C');
  setLocale('fr');
});

test('the migration is non-destructive and idempotent', () => {
  const migrated = migrateTaskNames(legacyBackupTasks);
  assert.equal(migrated[0].name, 'Vitamin C', 'the stored name is kept for old builds');
  assert.equal(migrateTaskNames(migrated), migrated, 'a second pass changes nothing');
});

test('a renamed default task is left exactly as typed', () => {
  const renamed = [{ ...legacyBackupTasks[0], name: 'Vit C le matin' }];
  const migrated = migrateTaskNames(renamed);
  assert.equal(migrated[0].nameKey, undefined);
  assert.equal(taskTitle(migrated[0]), 'Vit C le matin');
});

test('the migrated snapshot still validates as a v2 backup', () => {
  const snapshot = {
    pigs: [{ id: 'pig-0001', name: 'Choupi', photo: null, birthdate: '2024-02-01', notes: '', createdAt: '2026-01-01T09:00:00.000Z' }],
    weights: [{ id: 'weight-0001', pigId: 'pig-0001', grams: 980, at: '2026-11-29', createdAt: '2026-11-29T09:00:00.000Z' }],
    tasks: migrateTaskNames(legacyBackupTasks),
    logs: [{ id: 'log-00001', taskId: 'task-vit', pigId: 'pig-0001', date: '2026-11-29', createdAt: '2026-11-29T09:00:00.000Z' }],
    symptoms: [],
    photos: [],
    visits: [],
  };
  assert.deepEqual(validateSnapshot(snapshot), []);
  /* Extra field survives a JSON round-trip: backups stay forward-compatible. */
  const restored = JSON.parse(JSON.stringify(snapshot));
  assert.equal(restored.tasks[0].nameKey, 'vitamin_c');
  assert.equal(restored.tasks[0].name, 'Vitamin C');
});

/* A damaged `symptoms` row used to be announced as “suivis photo” — photo
   check-ins — and sent the person to the wrong screen, while the faulty row
   was a health concern. The store, its count line and the refusal must all
   name the concerns, and treatments stay a separate section. */
test('a damaged health concern is announced as a concern, not as a photo log', () => {
  for (const lang of ['fr', 'en']) {
    setLocale(lang);
    const section = t('backup.section.symptoms');
    const photoSection = t('backup.section.photos');
    const treatmentSection = t('backup.section.treatments');
    assert.notEqual(section, photoSection, `${lang}: concerns and photos are two sections`);
    assert.notEqual(section, treatmentSection, `${lang}: concerns and treatments are two sections`);
    /* The one-line refusal really carries that label. */
    const line = t('backup.error_line', { section, n: 1, msg: t('validate.invalid_date') });
    assert.match(line, new RegExp(section), `${lang}: ${line}`);
    assert.doesNotMatch(line, new RegExp(photoSection.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), lang);
  }
  setLocale('fr');
  assert.equal(t('backup.section.symptoms'), 'soucis');
  assert.equal(t('backup.section.treatments'), 'traitements');
  assert.equal(t('backup.section.photos'), 'photos');
  assert.equal(t('backup.one.symptoms'), 'souci');
  setLocale('en');
  assert.equal(t('backup.section.symptoms'), 'health concerns');
  assert.equal(t('backup.section.treatments'), 'treatments');
  assert.equal(t('backup.one.symptoms'), 'health concern');
});

test('the counts that describe concerns never say “suivi photo”', () => {
  setLocale('fr');
  for (const key of ['confirm.dossier_count', 'settings.symptom_count']) {
    for (const form of ['one', 'other']) {
      assert.doesNotMatch(t(key, { n: 2 }), /suivi photo|suivis photo/, `${key}.${form}`);
    }
    /* Substituting by hand: t() resolves the plural form itself. */
    const text = t(key, { n: 2 });
    assert.match(text, /soucis/, `${key}: ${text}`);
  }
  setLocale('fr');
});
