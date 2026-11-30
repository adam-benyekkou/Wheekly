/* Wheekly — theme plumbing tests
   Guards the two promises that are easy to break by accident:
   app.css only paints with palette tokens, and the small type stays legible. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'app.css'), 'utf8');
const html = readFileSync(join(here, '..', 'index.html'), 'utf8');

test('app.css paints with tokens, not hard-coded colours', () => {
  const lines = css.split('\n');
  const offenders = [];
  lines.forEach((line, i) => {
    if (/^\s*--[\w-]+:#[0-9a-f]{3,8};/i.test(line)) return;           // :root fallbacks
    const hit = line.match(/#[0-9a-f]{6}\b/i);
    if (hit) offenders.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepEqual(offenders, [], `hard-coded colours found:\n${offenders.join('\n')}`);
});

test('base type and secondary type stay at readable sizes', () => {
  const body = css.match(/--fs-body:([\d.]+)rem/);
  assert.ok(body, '--fs-body is a token');
  assert.ok(Number(body[1]) * 16 >= 16, `body is ${Number(body[1]) * 16}px`);
  assert.match(css, /body\{[^}]*font-size:var\(--fs-body\)/, 'body consumes --fs-body');
  const tiny = css.match(/\.tiny\{font-size:var\(--fs-meta\)\}/);
  assert.ok(tiny, 'secondary text uses the meta size');
  const meta = css.match(/--fs-meta:([\d.]+)rem/);
  assert.ok(meta && Number(meta[1]) * 16 >= 16, 'meta text is at least 16 px');
  const tab = css.match(/\.tabbar a\{[^}]*font-size:min\(([\d.]+)rem/);
  assert.ok(tab, 'tabbar link rule found');
  assert.ok(Number(tab[1]) * 16 >= 12, `tab labels are ${Number(tab[1]) * 16}px`);
});

test('theme boot loads before the app module and cannot use inline script', () => {
  assert.ok(html.indexOf('js/palettes.js') < html.indexOf('js/theme-boot.js'), 'palettes before boot');
  assert.ok(html.indexOf('js/theme-boot.js') < html.indexOf('js/main.js'), 'boot before module');
  assert.ok(!/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/i.test(html), 'no inline script (CSP)');
});

test('the service worker precaches every module the boot path needs', () => {
  const sw = readFileSync(join(here, '..', 'sw.js'), 'utf8');
  for (const file of ['js/palettes.js', 'js/theme-boot.js', 'js/theme.js', 'app.css', 'index.html']) {
    assert.ok(sw.includes(`./${file}`), `sw precaches ${file}`);
  }
});
