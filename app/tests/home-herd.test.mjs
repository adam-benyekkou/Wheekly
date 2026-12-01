/* Wheekly — the herd on Today is a grid, and every Chon fits.
   The old rail was a horizontal scroller: with 4 or 8 Chons the last cards
   were cut off the right edge. The guard is static (app.css + home.js) so a
   later style change cannot put the sideways scroll back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'app.css'), 'utf8');
const home = readFileSync(join(here, '..', 'js', 'views', 'home.js'), 'utf8');

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm'));
  return m ? m[1] : '';
}

test('the herd is a grid of auto-fill columns, not a sideways rail', () => {
  const herd = rule('.herd');
  assert.match(herd, /display:grid/, 'the herd lays out as a grid');
  assert.match(
    herd,
    /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,7\.75rem\),1fr\)\)/,
    'columns fill the width; the 7.75rem floor grows with the text',
  );
  assert.match(herd, /gap:var\(--s2\)/, 'gaps come from a token');
  assert.doesNotMatch(herd, /overflow-x/, 'no horizontal scroll on the section');
  assert.doesNotMatch(css, /\.rail\b/, 'the rail rules are gone');
  assert.doesNotMatch(home, /class="rail"/, 'Today no longer renders a rail');
  assert.match(home, /class="herd"/, 'Today renders the grid');
});

test('a card never clips its Chon: the name wraps and keeps its full form', () => {
  const name = rule('.pig-card .pig-name');
  assert.doesNotMatch(name, /white-space:nowrap/, 'the name wraps instead of being clipped');
  assert.doesNotMatch(name, /text-overflow:ellipsis/, 'no ellipsis on the name');
  assert.match(name, /overflow-wrap:break-word/, 'a very long word breaks inside the card');
  assert.match(name, /font-size:var\(--fs-meta\)/, '16 px floor for the name');

  assert.match(home, /class="pig-card"[^>]*title="\$\{esc\(pig\.name\)\}"[^>]*aria-label="\$\{esc\(pig\.name\)\}"/,
    'the full name travels with the card for title and screen readers');
  const card = rule('.pig-card');
  assert.match(card, /min-height:var\(--tap\)/, 'the whole card is at least a 48 px target');
  assert.match(card, /min-width:0/, 'grid items may shrink instead of pushing the row');
  assert.match(rule('.pig-card .pig-text'), /min-width:0/, 'the text column shrinks, not the card');

  /* Tabular figures on the weight and the delta: digits line up, nothing jumps. */
  assert.match(rule('.pig-card .grams'), /font-variant-numeric:tabular-nums/);
  assert.match(rule('.pig-card .delta-line'), /font-variant-numeric:tabular-nums/);
});

test('huge text falls back to one full-width row per Chon', () => {
  assert.match(css, /@container \(max-width:14rem\)\{[^}]*\.pig-card\{flex-direction:row/,
    'at 150–200 % text the card reads as a row');
});
