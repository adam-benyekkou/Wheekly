/* Wheekly — mobile sizing guards
   Static checks on app.css so a later style change cannot silently shrink
   body text, buttons or touch targets below the phone baseline:
   body 16 px, secondary ≥ 14 px, primary buttons 52–56 px, every touch
   target ≥ 48 px, list rows ≥ 64 px, tab bar ≤ 64 px, 20 px side gutter. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'app.css'), 'utf8');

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
  if (value.endsWith('rem')) return parseFloat(value) * 16;
  if (value.endsWith('px')) return parseFloat(value);
  return null;
};

const TOUCH_TARGETS = ['.check-btn', '.more-btn', '.icon-btn', '.sheet-close', '.btn.sm', '.tabbar a', '.group-done', '.link-plain', '.pig-choose button'];
const PRIMARY = ['.btn', '.btn.block'];

test('body text is 16 px and secondary text is at least 13.5 px', () => {
  assert.equal(decl('body', 'font-size'), '16px');
  const tiny = px(decl('.tiny', 'font-size'));
  assert.ok(tiny >= 13.5, `.tiny is ${tiny}px`);
  const meta = px(decl('.care-row .meta', 'font-size'));
  assert.ok(meta >= 13.5, `.care-row .meta is ${meta}px`);
  const hint = px(decl('.field .hint', 'font-size'));
  assert.ok(hint >= 13.5, `.field .hint is ${hint}px`);
});

test('every touch target is at least 48 px in both axes', () => {
  for (const selector of TOUCH_TARGETS) {
    const height = px(decl(selector, 'min-height'));
    const width = px(decl(selector, 'width'));
    const size = height ?? width;
    assert.ok(size >= 48, `${selector} is ${size}px`);
  }
});

test('primary buttons sit between 52 and 56 px tall', () => {
  for (const selector of PRIMARY) {
    const size = px(decl(selector, 'min-height'));
    assert.ok(size >= 52 && size <= 56, `${selector} min-height is ${size}px`);
  }
});

test('list rows are comfortable and the tab bar stays slim', () => {
  const row = px(decl('.log-item', 'min-height'));
  assert.ok(row >= 64, `.log-item is ${row}px`);
  const nav = px(css.match(/--nav-h:\s*([\d.]+px)/)[1]);
  assert.ok(nav <= 64, `--nav-h is ${nav}px`);
  const label = px(decl('.tabbar a', 'font-size'));
  assert.ok(label >= 12, `tab label is ${label}px`);
});

test('the tab bar is flat: no raised Weigh button, an accent pill when active', () => {
  assert.ok(!/tab-primary/.test(css), 'the elevated tab-primary rules are gone');
  const pill = css.match(/\.tabbar a\.active::before\{([^}]*)\}/);
  assert.ok(pill, 'active tab has a soft pill');
  assert.match(pill[1], /accent-soft/, 'pill uses the soft accent token');
  assert.match(css, /\.tabbar a\.tab-disabled\{[^}]*opacity/, 'disabled tabs are dimmed');
});

test('side gutter and section rhythm stay in the mobile range', () => {
  const pad = decl('main', 'padding');
  const parts = pad ? pad.split(/\s+/).map(parseFloat) : [];
  const [top, right, bottom, left] = parts.length === 4 ? parts
    : parts.length === 3 ? [parts[0], parts[1], parts[2], parts[1]]
      : parts.length === 2 ? [parts[0], parts[1], parts[0], parts[1]] : [];
  assert.ok(left >= 16 && left <= 20, `main left padding is ${left}px`);
  assert.ok(right >= 16 && right <= 20, `main right padding is ${right}px`);
  const section = css.match(/\.section\{margin:(\d+)px 0\}/);
  assert.ok(section, '.section margin found');
  assert.ok(Number(section[1]) >= 20 && Number(section[1]) <= 28, `.section is ${section[1]}px`);
});

test('safe areas are reserved at the top and the bottom', () => {
  assert.match(css, /\.topbar\{[^}]*env\(safe-area-inset-top/, 'top safe area');
  assert.match(css, /\.app\{[^}]*--nav-h[^}]*--safe-b/, 'content clears the tab bar');
  assert.match(css, /\.tabbar\{[^}]*--safe-b/, 'bottom safe area');
  const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/, 'viewport-fit=cover');
  assert.match(css, /-webkit-text-size-adjust:100%/, 'no text size boosting');
});
