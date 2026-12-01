/* Wheekly — the pig scope picker in the care form.
   Native checkboxes stay in the tab order and in the accessibility tree; the
   row is the 48 px target and every state is painted with palette tokens. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const css = readFileSync(join(appDir, 'app.css'), 'utf8');
const forms = readFileSync(join(appDir, 'js', 'forms.js'), 'utf8');

const block = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm'));
  return m ? m[1] : '';
};

test('the care form keeps a real checkbox for every Chon, with their face', () => {
  assert.match(forms, /<label class="pig-check">\s*<input type="checkbox" name="pigIds"/);
  assert.match(forms, /class="pig-check-name"/);
  assert.match(forms, /class="pig-check-mark"/);
  /* the initial-only disc is gone: the row renders the shared avatar */
  assert.match(forms, /pigAvatar\(p, 'xs', \{ cls: 'pig-check-avatar' \}\)/);
  assert.doesNotMatch(forms, /pig-check-avatar" aria-hidden="true">\$\{esc\(\(p\.name/);
});

test('the checkbox is hidden from sight but not from the keyboard or a reader', () => {
  const body = block('.pig-check input');
  assert.match(body, /opacity:0/, 'transparent');
  assert.doesNotMatch(body, /display:none|visibility:hidden/, 'still focusable and announced');
  assert.match(body, /inline-size:1px/);
  assert.match(body, /position:absolute/);
});

test('the row itself is the touch target', () => {
  const body = block('.pig-checks .pig-check');
  const min = body.match(/min-height:\s*([\d.]+)px/);
  assert.ok(min && Number(min[1]) >= 48, `row is ${min ? min[1] : '?'}px`);
  assert.match(body, /display:flex/, 'the label is a full-width row, not an inline chip');
});

test('focus, checked and reduced motion are all handled', () => {
  assert.match(css, /\.pig-check:has\(input:focus-visible\)\{[^}]*outline[^}]*var\(--accent\)/);
  assert.match(css, /\.pig-check:has\(input:checked\)\{[^}]*var\(--accent-soft\)/);
  assert.match(css, /\.pig-check:has\(input:checked\) \.pig-check-mark\{[^}]*var\(--accent\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{[\s\S]*?\.pig-check[^}]*transition:none/);
});

test('every colour in the component comes from a token', () => {
  const component = css.slice(css.indexOf('.pig-checks{'), css.indexOf('.chip{'));
  assert.doesNotMatch(component, /#[0-9a-fA-F]{3,8}\b/, 'no raw hex');
  assert.doesNotMatch(component, /rgba?\(/, 'no raw rgb');
});
