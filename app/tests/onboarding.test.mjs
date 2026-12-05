/* Wheekly — first launch
   A database with no pig must open on its own screen: one idea, one gesture.
   The tests render Home for real (fake IndexedDB, no DOM) and read the markup,
   then pin the four rules the brief asks for: rendered with zero pigs, exactly
   one primary CTA that opens the existing pig form, gone the moment one pig
   exists, and both languages mirrored. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db } = await import('../js/db.js');
const { viewHome } = await import('../js/views/home.js');
const { onboardingHTML } = await import('../js/views/onboarding.js');
const { DICT } = await import('../js/i18n/dict.js');
const { setLocale, t } = await import('../js/i18n/index.js');

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

const buttons = (html) => [...html.matchAll(/<(button|a)\b[^>]*class="([^"]*\bbtn\b[^"]*)"[^>]*>/g)]
  .map((m) => m[0]);

test('an empty database renders the first-launch screen, not a blank page', async () => {
  setLocale('en');
  for (const store of ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments']) {
    await db.clear(store);
  }
  const html = await viewHome();
  assert.match(html, /class="onboarding"/, 'the dedicated screen is there');
  assert.match(html, /class="onb-face"/, 'the B2 face is soberly present');
  assert.match(html, /Start with your first pig/, 'the headline speaks');
  assert.match(html, /Weigh-ins, care tasks, health concerns and vet visits/, 'the copy lists what Wheekly keeps');
  assert.doesNotMatch(html, /class="card start-card"/, 'the old card is gone');
  assert.doesNotMatch(html, /id="care-badge"/, 'no herd, no badge');
});

test('exactly one primary CTA, and it opens the existing pig sheet', async () => {
  setLocale('en');
  const html = onboardingHTML();
  const all = buttons(html);
  assert.equal(all.length, 1, `one .btn in the screen, got ${all.length}`);
  assert.match(all[0], /data-action="open-pig-form"/, 'it reuses the Chon form action');
  assert.match(all[0], /class="btn block onb-cta"/, 'and is the primary, full-width gesture');
  /* "Restore a backup" stays a quiet link, never a second button competing. */
  assert.match(html, /class="link-plain"[^>]*data-action="pick-import"/);
  assert.doesNotMatch(html, /<button[^>]*class="btn[^"]*"[^>]*data-action="pick-import"/);
});

test('the screen disappears the moment one pig exists', async () => {
  setLocale('en');
  await db.clear('pigs');
  await db.put('pigs', { id: 'pig-00000001', name: 'Biscuit', photo: null, notes: '', birthdate: null, createdAt: '2026-01-01T00:00:00.000Z' });
  const html = await viewHome();
  assert.doesNotMatch(html, /class="onboarding"/, 'Home is itself again');
  assert.match(html, /Biscuit/, 'the herd shows');
  assert.match(html, /class="herd"/);
});

test('French is a full mirror, and the copy keeps « Chon » capitalised', async () => {
  setLocale('fr');
  assert.ok(DICT.fr['onboarding.keeps'] && DICT.en['onboarding.keeps'], 'both languages define the line');
  assert.match(DICT.fr['onboarding.keeps'], /Chon/, 'French names the animal, capitalised');
  assert.doesNotMatch(DICT.en['onboarding.keeps'], /Chon/, 'English says pig, never Chon');

  const fr = onboardingHTML();
  assert.match(fr, /Ajouter ton premier Chon/, 'the CTA reads in French');
  assert.match(fr, /Restaurer une sauvegarde/);
  const en = (() => { setLocale('en'); const out = onboardingHTML(); setLocale('fr'); return out; })();
  assert.match(en, /Add your first pig/);
  /* Same anatomy in both languages: one screen, one button. */
  assert.equal(buttons(fr).length, buttons(en).length);
  assert.equal((fr.match(/class="onb-face"/g) || []).length, 1);
  assert.equal((en.match(/class="onb-face"/g) || []).length, 1);
});

test('the onboarding screen is precached and its style is token-driven', () => {
  const sw = read('sw.js');
  assert.match(sw, /'\.\/js\/views\/onboarding\.js',/, 'offline first launch still works');
  const css = read('app.css');
  const block = (css.match(/\.onboarding\{([^}]*)\}/) || [])[1] || '';
  assert.ok(block, '.onboarding has its own rule');
  assert.match(block, /max-width:34ch/, 'one measure, no card grid');
  assert.match(block, /display:flex/);
  assert.match((css.match(/\.onb-title\{([^}]*)\}/) || [])[1] || '', /font-size:var\(--fs-h1\)/);
  assert.match((css.match(/\.onb-lede\{([^}]*)\}/) || [])[1] || '', /font-size:var\(--fs-body\)/);
  assert.match((css.match(/\.onb-cta\{([^}]*)\}/) || [])[1] || '', /width:100%/);
  assert.doesNotMatch(css, /\.start-card/, 'the dead card rules went with the card');
  assert.doesNotMatch(css, /\.start-face/, 'and the dead face rule too');
  /* Home must not grow a second empty state for the same case. */
  assert.doesNotMatch(read('js', 'views', 'home.js'), /start-card/);
});

test('Care and Weigh keep their own empty states for the "no pig left" case', () => {
  const care = read('js', 'views', 'care.js');
  assert.match(care, /care\.add_pig_notice/, 'the Care notice still names the missing pig');
  assert.match(read('js', 'views', 'weigh.js'), /weigh\.sub_empty/, 'Weigh keeps its own empty state');
  assert.equal(t('onboarding.keeps', {}, 'en'), DICT.en['onboarding.keeps']);
});
