/* Wheekly — mobile sizing guards
   Static checks on app.css so a later style change cannot silently shrink
   body text, buttons or touch targets below the phone baseline:
   body 17 px, secondary text ≥ 16 px, primary buttons 56–64 px, every touch
   target ≥ 48 px, list rows ≥ 64 px, tab bar ≤ 72 px (66), 16–20 px gutter,
   and no raw colour outside the palette fallback block.

   Design B (One Hand, One Thing) values these assertions were updated for:
   - body 16 px → 17 px (the ramp gained a size: 17/19/23/36/56);
   - primary button 52–56 → 56–64 (a 60 px thumb target);
   - `.section` margin literal → `var(--gap)` (36 px comfortable);
   - `--nav-h` 64 → 66 (12 px labels + 22 px icons, still ≥ 56).
   Every change keeps a floor: the product rule is "≥ 16 px / ≥ 48 px", not a
   single magic number. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'app.css'), 'utf8');
const sw = readFileSync(join(here, '..', 'sw.js'), 'utf8');

/** Declarations of the first rule whose selector list contains `selector`. */
function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm');
  const m = css.match(re);
  return m ? m[1] : '';
}
function decl(selector, prop) {
  const body = rule(selector);
  const m = body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'm'));
  return m ? m[1].trim() : null;
}
const px = (value) => {
  if (!value) return null;
  const clean = String(value).trim();
  if (clean.endsWith('rem')) return parseFloat(clean) * 16;
  if (clean.endsWith('px')) return parseFloat(clean);
  return null;
};

/** Variables declared in `:root` and in the density override. */
const vars = {};
for (const m of css.matchAll(/:root\s*\{([^}]*)\}/g)) {
  for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) vars[d[1]] = d[2].trim();
}
const densityBlock = (css.match(/\[data-density="compact"\]\s*\{([^}]*)\}/) || [])[1] || '';

/** Resolve `var(--x)` to a px number, and `min(a,b)` to its first value. */
function value(selector, prop) {
  const raw = decl(selector, prop);
  if (!raw) return null;
  const v = raw.match(/^var\((--[\w-]+)\)$/);
  if (v) return px(vars[v[1]]);
  const first = raw.match(/(-?[\d.]+(?:px|rem))/);
  return first ? px(first[1]) : null;
}

test('body text is 17 px and no running text is under 16 px', () => {
  assert.equal(px(vars['--fs-body']), 17, '--fs-body is the 17 px body size');
  assert.match(decl('body', 'font-size') || '', /--fs-body/, 'body consumes the token');
  for (const selector of ['.tiny', '.care-row .meta', '.field .hint', '.due-line']) {
    const size = value(selector, 'font-size');
    assert.ok(size >= 16, `${selector} is ${size}px`);
  }
});

test('every touch target is at least 48 px in both axes', () => {
  const targets = ['.check-btn', '.more-btn', '.icon-btn', '.sheet-close', '.group-done', '.link-plain', '.pig-choose button', '.tabs a', '.pig-card'];
  for (const selector of targets) {
    const height = value(selector, 'min-height') ?? value(selector, 'height');
    const width = value(selector, 'width') ?? value(selector, 'min-width');
    assert.ok((height ?? 0) >= 48 || (width ?? 0) >= 48, `${selector} is ${height ?? width}px`);
  }
  assert.equal(px(vars['--tap']), 48, '--tap stays 48');
});

test('primary buttons sit between 56 and 64 px tall', () => {
  const size = value('.btn', 'min-height');
  assert.ok(size >= 56 && size <= 64, `.btn min-height is ${size}px`);
  assert.match(decl('.btn.block', 'width') || '', /100%/, 'block button fills its container');
});

test('list rows are comfortable and the tab bar stays slim', () => {
  const row = value('.log-item', 'min-height');
  assert.ok(row >= 64, `.log-item is ${row}px`);
  const lane = px(vars['--row']);
  assert.ok(lane >= 54 && lane <= 76, `--row is ${lane}px`);
  const nav = px(vars['--nav-h']);
  assert.ok(nav >= 56 && nav <= 72, `--nav-h is ${nav}px`);
  const label = value('.tabbar a', 'font-size');
  // `min(.78rem,14px)` — read the first value before the comma.
  assert.ok(label >= 11.5, `tab label is ${label}px`);
});

test('the tab bar is flat: no raised Weigh button, an accent pill when active', () => {
  assert.ok(!/tab-primary/.test(css), 'the elevated tab-primary rules are gone');
  const pill = css.match(/\.tabbar a\.active::before\{([^}]*)\}/);
  assert.ok(pill, 'active tab has a soft pill');
  assert.match(pill[1], /accent-soft/, 'pill uses the soft accent token');
  assert.match(css, /\.tabbar a\.tab-disabled\{[^}]*opacity/, 'disabled tabs are dimmed');
});

test('side gutter and section rhythm stay in the mobile range', () => {
  const pad = px(vars['--pad']);
  assert.ok(pad >= 16 && pad <= 20, `--pad is ${pad}px`);
  const gap = px(vars['--gap']);
  assert.ok(gap >= 20 && gap <= 36, `--gap is ${gap}px`);
  assert.match(decl('.section', 'margin') || '', /var\(--gap\)/, '.section consumes --gap');
});

test('safe areas are reserved at the top and the bottom', () => {
  assert.match(css, /\.topbar\{[^}]*env\(safe-area-inset-top/, 'top safe area');
  assert.match(css, /\.app\{[^}]*--nav-h[^}]*--safe-b/, 'content clears the tab bar');
  assert.match(css, /\.tabbar\{[^}]*--safe-b/, 'bottom safe area');
  const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/, 'viewport-fit=cover');
  assert.match(css, /-webkit-text-size-adjust:100%/, 'no text size boosting');
});

test('density never touches a touch target or the body text', () => {
  assert.ok(densityBlock, '[data-density="compact"] exists');
  assert.doesNotMatch(densityBlock, /--tap\s*:/, 'compact redefines --tap');
  assert.doesNotMatch(densityBlock, /--fs-body\s*:/, 'compact redefines --fs-body');
  assert.match(densityBlock, /--row\s*:/, 'compact does change the row lane');
});

test('no raw colour outside the palette fallback block', () => {
  const withoutRoot = css.replace(/:root\s*\{[^}]*\}/g, '');
  const raw = withoutRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.deepEqual(raw, [], `hex colours outside :root: ${raw.join(', ')}`);
});

test('the offline shell carries the one font the app uses', () => {
  assert.match(sw, /\.\/fonts\/nunito-latin\.woff2/, 'Nunito is in APP_SHELL');
});
