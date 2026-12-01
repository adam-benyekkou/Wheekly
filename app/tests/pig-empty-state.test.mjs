/* Wheekly — "pas encore pesé" belongs to the pig's own page.
   The list card stays silent about weight until a first number exists. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { setLocale } from '../js/i18n/index.js';
import { notWeighed, notWeighedPill } from '../js/empty-state.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');

test('a pig page says "pas encore pesé" as long as no weigh-in exists', () => {
  setLocale('fr');
  const pill = notWeighedPill({ latest: null, delta: null, count: 0 });
  assert.equal(notWeighed({ latest: null }), true);
  assert.match(pill, /class="pill not-weighed"/);
  assert.match(pill, /pas encore pesé/);
});

test('once a pig has a weigh-in, the page drops the state', () => {
  setLocale('fr');
  const sum = { latest: { grams: 980, at: '2026-11-20' }, delta: 12, count: 1 };
  assert.equal(notWeighed(sum), false);
  assert.equal(notWeighedPill(sum), '');
});

test('the state speaks English too, and neither version leaks the other', () => {
  setLocale('en');
  assert.match(notWeighedPill({ latest: null }), /not weighed yet/);
  setLocale('fr');
  assert.doesNotMatch(notWeighedPill({ latest: null }), /not weighed/);
});

test('the pigs list never shows the state — Adam\'s earlier decision stands', () => {
  const list = read('js', 'views', 'pigs.js');
  assert.doesNotMatch(list, /notWeighed|not-weighed|empty-state/, 'the list card imports no weigh-state');
  assert.doesNotMatch(list, /pigs\.new/, 'the list card never prints "pas encore pesé"');
  assert.doesNotMatch(list, /class="pill/, 'the list card carries no pill at all');
});

test('the pill sits in the pig header and wraps instead of spilling', () => {
  const page = read('js', 'views', 'pig.js');
  assert.match(page, /hero-tags/);
  assert.match(page, /notWeighedPill\(sum\)/);
  const css = read('app.css');
  assert.match(css, /\.hero-tags\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.hero-tags \.pill\{[^}]*white-space:normal/);
});
