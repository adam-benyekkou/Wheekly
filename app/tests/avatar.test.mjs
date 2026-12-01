/* Wheekly — avatar.js
   One component renders a Chon: their photo when there is one, their initial
   otherwise. Every screen that names a Chon goes through it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pigAvatar } from '../js/avatar.js';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const css = readFileSync(join(appDir, 'app.css'), 'utf8');

test('a Chon with a photo renders a round, cover-cropped image', () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
  const html = pigAvatar({ name: 'Choupi', photo: blob }, 'xs');
  assert.match(html, /class="avatar xs"/);
  assert.match(html, /<img src="[^"]+" alt="" loading="lazy" decoding="async">/,
    'decorative by default, lazy so a rail of 8 Chons costs nothing');
  assert.match(css, /\.avatar img\{[^}]*object-fit:cover/, 'photos fill the circle');
});

test('without a photo the avatar falls back to a coloured initial', () => {
  assert.equal(pigAvatar({ name: 'choupi' }, 'sm'), '<span class="avatar sm" aria-hidden="true">C</span>');
  assert.equal(pigAvatar({ name: '' }, 'sm'), '<span class="avatar sm" aria-hidden="true">?</span>', 'a nameless row still renders');
  assert.match(pigAvatar({ name: 'Mochi' }, 'md', { alt: true }), /role="img" aria-label="Mochi"/,
    'standalone avatar announces the name');
});

test('the sizes every screen uses exist as tokens, all at least 32 px', () => {
  for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) {
    const m = css.match(new RegExp(`\\.avatar\\.${size}\\{width:(\\d+)px`));
    assert.ok(m && Number(m[1]) >= 32, `.avatar.${size}`);
  }
  assert.match(css, /\.avatar\{[^}]*border-radius:50%/, 'round');
});

test('the picker rows and the care list use the shared component, not their own disc', () => {
  const forms = readFileSync(join(appDir, 'js', 'forms.js'), 'utf8');
  const care = readFileSync(join(appDir, 'js', 'views', 'care.js'), 'utf8');
  const home = readFileSync(join(appDir, 'js', 'views', 'home.js'), 'utf8');
  for (const [name, src] of [['forms', forms], ['care', care], ['home', home]]) {
    assert.match(src, /pigAvatar\(/, `${name}.js renders the shared avatar`);
    assert.doesNotMatch(src, /charAt\(0\)\.toUpperCase\(\)/, `${name}.js draws no initial of its own`);
  }
});
