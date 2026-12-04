/* Wheekly — avatar.js
   One component renders a Chon: their photo when there is one, the B2 head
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
  assert.doesNotMatch(html, /avatar-face/, 'a photo means no fallback face');
});

test('without a photo the avatar falls back to the B2 head, not an initial', () => {
  const html = pigAvatar({ name: 'choupi' }, 'sm');
  assert.match(html, /<span class="avatar sm" style="--pig-tint:hsl\([^)]+\);--pig-blush:hsl\([^)]+\)" aria-hidden="true">/);
  assert.match(html, /<svg class="avatar-face" viewBox="0 0 48 48"/);
  assert.match(html, /class="af-head"/, 'the head follows the per-Chon tint');
  assert.match(html, /class="af-ink" fill-rule="evenodd"/, 'eyes are solid with a catchlight');
  assert.doesNotMatch(html, />C</, 'no letter stands in for the face');

  const nameless = pigAvatar({ name: '' }, 'sm');
  assert.match(nameless, /avatar-face/, 'a nameless row still renders a face');
  assert.match(pigAvatar({ name: 'Mochi' }, 'md', { alt: true }), /role="img" aria-label="Mochi"/,
    'standalone avatar announces the name');
});

test('the fallback colour is stable per name and shared across sizes', () => {
  const a = pigAvatar({ name: 'Mochi' }, 'xs');
  const b = pigAvatar({ name: 'Mochi' }, 'xl');
  const c = pigAvatar({ name: 'Choupi' }, 'xs');
  const tint = (html) => html.match(/--pig-tint:([^;]+);/)[1];
  assert.equal(tint(a), tint(b), 'same Chon, same hue at every size');
  assert.notEqual(tint(a), tint(c), 'two Chons do not share a face');
});

test('the sizes every screen uses exist as tokens, all at least 32 px', () => {
  for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) {
    const m = css.match(new RegExp(`\\.avatar\\.${size}\\{width:(\\d+)px`));
    assert.ok(m && Number(m[1]) >= 32, `.avatar.${size}`);
  }
  assert.match(css, /\.avatar\{[^}]*border-radius:50%/, 'round');
  assert.match(css, /\.af-head\{fill:var\(--pig-tint/, 'the head is tinted by CSS, not by the markup');
  assert.match(css, /\.af-ink\{fill:var\(--pig-line\)\}/, 'the ink stays dark in every theme');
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
