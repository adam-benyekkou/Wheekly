/* Wheekly — a calm Today says one thing and offers one way forward.
   The title, a quiet "Peser" at 48 px, and nothing else. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { DICT } from '../js/i18n/dict.js';
import { setLocale } from '../js/i18n/index.js';
import { calmTodayCard } from '../js/empty-state.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const read = (...parts) => readFileSync(join(appDir, ...parts), 'utf8');


/* The app now defaults to English; these assertions are about the French UI. */
setLocale('fr');
test('a calm Today shows the title and a quiet "Peser", nothing more', () => {
  setLocale('fr');
  const card = calmTodayCard('<svg></svg>');
  assert.match(card, /Rien à faire aujourd’hui/);
  assert.match(card, /<a class="link-plain calm-weigh" href="#\/weigh">Peser<\/a>/);
  assert.doesNotMatch(card, /tiny muted/, 'no accompanying sentence');
  assert.equal(DICT.fr['home.nothing_body'], undefined, 'the old sentence is gone from French');
  assert.equal(DICT.en['home.nothing_body'], undefined, 'and from English');

  setLocale('en');
  const english = calmTodayCard('<svg></svg>');
  assert.match(english, /Nothing to do today/);
  assert.match(english, />Weigh<\/a>/);
  setLocale('fr');
});

test('the calm card reaches the weigh screen in one 48 px target', () => {
  const css = read('app.css');
  assert.match(css, /\.calm-card \.calm-weigh\{[^}]*min-height:48px/);
  assert.match(css, /\.calm-card\{[^}]*flex-wrap:wrap/, 'it wraps instead of overflowing at 320 px');
  assert.match(read('js', 'views', 'home.js'), /calmTodayCard/);
});
