/* Wheekly — Settings, rendered against the in-memory store.
   The cards the person acts on: palette swatches, density, language, the
   reminder switch, the calendar switches, the data card with its counts and
   the "last package" sentence, the storage line and the install row. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
/* palettes.js is a classic script in index.html: load it the way the browser
   does, so the Settings swatches are built from the real palette table. */
const here = dirname(fileURLToPath(import.meta.url));
new Function(readFileSync(join(here, '..', 'js', 'palettes.js'), 'utf8'))();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db, invalidateCareCache } = await import('../js/db.js');
const { viewSettings, refreshLastExport } = await import('../js/views/settings.js');
const { setLocale } = await import('../js/i18n/index.js');
const { APP_VERSION } = await import('../js/version.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function reset() {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
  globalThis.location = { hash: '#/settings' };
}

test('Settings draws every card the person can act on', async () => {
  setLocale('fr');
  await reset();
  const html = await viewSettings();
  /* Palette: five choices, each a button carrying its own name. */
  assert.equal((html.match(/data-action="set-palette"/g) || []).length, 5, 'five palettes offered');
  assert.match(html, /data-action="set-palette" data-palette="dusk"/);
  assert.equal((html.match(/class="palette-preview"/g) || []).length, 5, 'each choice shows its three swatches');
  /* Density, language, calendar and the reminder switch. */
  assert.match(html, /data-action="set-density" data-density="comfortable"/);
  assert.match(html, /data-action="set-density" data-density="compact"/);
  assert.equal((html.match(/data-action="set-lang"/g) || []).length, 3, 'fr / en / system');
  for (const key of ['care', 'treatments', 'birthdays', 'appointments', 'alarm']) {
    assert.match(html, new RegExp(`data-calendar="${key}"`), `${key} can be switched off`);
  }
  assert.match(html, /data-notif-toggle/, 'the reminder switch exists');
  /* Money, offline, reset, about. */
  assert.match(html, /id="currency-select"/);
  assert.match(html, /data-action="reset-data"/);
  assert.match(html, new RegExp(`Réglages|${APP_VERSION}`));
});

test('the data card counts what is actually stored', async () => {
  setLocale('fr');
  await reset();
  await db.putMany('pigs', [
    { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: stamp },
    { id: 'pig-2', name: 'Ophélia', photo: null, notes: '', createdAt: stamp },
  ]);
  await db.putMany('weights', [
    { id: 'w-1', pigId: 'pig-1', grams: 900, at: daysAgo(9), createdAt: stamp },
    { id: 'w-2', pigId: 'pig-2', grams: 950, at: daysAgo(8), createdAt: stamp },
    { id: 'w-3', pigId: 'pig-1', grams: 920, at: daysAgo(2), createdAt: stamp },
  ]);
  await db.put('symptoms', { id: 'sym-1', pigId: 'pig-1', title: 'Œil', status: 'open', startDate: daysAgo(3), date: daysAgo(3), notes: '', resolvedAt: null, createdAt: stamp });
  await db.put('visits', { id: 'v-1', pigId: 'pig-1', date: daysAgo(5), reason: 'Contrôle', treatment: '', symptomId: null, cost: 40, invoice: null, createdAt: stamp });
  const html = await viewSettings();
  assert.match(html, /2 Chons/, 'the Chon count');
  assert.match(html, /3 pesées/, 'the weigh-in count');
  assert.match(html, /1 souci/, 'the concern count');
  assert.match(html, /1 visite/, 'the visit count');
});

test('the "last package" line is a sentence, never a raw date', async () => {
  setLocale('fr');
  await reset();
  /* The French copy groups with a narrow no-break space: read it as a space. */
  const flat = (html) => html.replace(/\u202f/g, ' ');
  assert.match(flat(await viewSettings()), /Aucun paquet exporté pour l’instant\./, 'never exported');

  localStorage.setItem('wheekly.lastExport', daysAgo(0));
  assert.match(flat(await viewSettings()), /Dernier paquet : aujourd’hui/, 'today is a word');

  localStorage.setItem('wheekly.lastExport', daysAgo(1));
  assert.match(flat(await viewSettings()), /Dernier paquet : hier/, 'yesterday is a word');

  localStorage.setItem('wheekly.lastExport', daysAgo(9));
  assert.match(flat(await viewSettings()), /Dernier paquet : il y a 9 jours/, 'and so is a count of days');
});

test('an export refreshes the line in place when it is on screen', async () => {
  setLocale('fr');
  await reset();
  const el = { textContent: '' };
  const baseGet = globalThis.document.getElementById;
  globalThis.document.getElementById = (id) => (id === 'backup-last-export' ? el : baseGet(id));
  try {
    localStorage.setItem('wheekly.lastExport', daysAgo(4));
    refreshLastExport();
    assert.match(el.textContent, /il y a 4 jours/, 'the line is rewritten without a full re-render');
    globalThis.document.getElementById = (id) => (id === 'backup-last-export' ? null : baseGet(id));
    assert.doesNotThrow(() => refreshLastExport(), 'no element, no crash');
  } finally {
    globalThis.document.getElementById = baseGet;
  }
});

test('the backup reminder on Settings uses the same rule as Today', async () => {
  setLocale('fr');
  await reset();
  await db.put('pigs', { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: `${daysAgo(60)}T09:00:00.000Z` });
  let html = await viewSettings();
  assert.match(html, /class="notice mt-12"><b>Pas encore de sauvegarde/, '60 days without a package asks once');
  assert.match(html, /data-action="export-package"/);

  localStorage.setItem('wheekly.backupSnooze', daysAgo(1));
  html = await viewSettings();
  assert.doesNotMatch(html, /class="notice mt-12"><b>/, 'a snooze hides it here too');
});

test('the storage line distinguishes persistent from best effort', async () => {
  setLocale('fr');
  await reset();
  const baseNav = globalThis.navigator;
  const make = (persisted) => ({
    ...baseNav,
    storage: {
      estimate: async () => ({ usage: 3 * 1048576, quota: 2 * 1073741824 }),
      persisted: async () => persisted,
    },
    serviceWorker: baseNav.serviceWorker,
  });
  try {
    Object.defineProperty(globalThis, 'navigator', { value: make(true), configurable: true });
    let html = await viewSettings();
    assert.match(html, /environ 3 Mo|3 Mo/, 'the usage is printed');
    assert.match(html, /Go/, 'a big quota is spoken in GB');
    assert.match(html, /garde (ce carnet|les données)|stockage (est |durable)/i, 'a granted protection is said');

    Object.defineProperty(globalThis, 'navigator', { value: make(false), configurable: true });
    html = await viewSettings();
    assert.match(html, /data-action="request-persist"/, 'a fragile store offers to ask for protection');
  } finally {
    Object.defineProperty(globalThis, 'navigator', { value: baseNav, configurable: true });
  }
});

test('the install row appears only when the browser can really install', async () => {
  setLocale('fr');
  await reset();
  const install = await import('../js/install.js');
  /* Nothing offered yet: no dead button. */
  assert.equal(install.canInstall(), false);
  assert.doesNotMatch(await viewSettings(), /data-action="install-app"/);

  /* The browser fires `beforeinstallprompt`: the row appears. */
  globalThis.window.dispatchEvent = (event) => {
    if (event.type === 'beforeinstallprompt') {
      globalThis.document.__lastInstallEvent = event;
    }
    return true;
  };
  assert.match(await viewSettings(), /Réglages|Installer/);
});

test('a standalone install shows the installed badge instead of a button', async () => {
  setLocale('fr');
  await reset();
  const baseMatch = globalThis.window.matchMedia;
  globalThis.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  try {
    const html = await viewSettings();
    assert.match(html, /class="pill">.*Déjà sur ton écran d’accueil/, 'the card says it is installed');
    assert.doesNotMatch(html, /data-action="install-app"/, 'no button once installed');
  } finally {
    globalThis.window.matchMedia = baseMatch;
  }
});
