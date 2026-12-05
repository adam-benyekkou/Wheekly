/* Wheekly — the start screen tests.
   The splash is painted by index.html itself, before main.js runs: it must keep
   the brand (face + "Wheekly"), use palette tokens only, stay out of the way
   for 120 ms, fade on the first route and never depend on a script to appear. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const css = readFileSync(join(appDir, 'app.css'), 'utf8');
const sw = readFileSync(join(appDir, 'sw.js'), 'utf8');
const main = readFileSync(join(appDir, 'js/main.js'), 'utf8');
const offline = readFileSync(join(appDir, 'offline.html'), 'utf8');
const manifest = JSON.parse(readFileSync(join(appDir, 'manifest.webmanifest'), 'utf8'));

const styleBlock = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
const splashMarkup = (html.match(/<div id="splash"[\s\S]*?<\/div>/) || [])[0] || '';

test('the start screen is markup, painted before any script', () => {
  assert.ok(splashMarkup, 'index.html carries #splash');
  assert.match(splashMarkup, /role="status"/, 'a status region, not a dialog');
  assert.match(splashMarkup, />Wheekly</, 'the brand word is in the markup');
  assert.match(splashMarkup, /class="splash-word"[^>]*>Wheekly</, 'the word under the logo');
  assert.match(splashMarkup, /class="af-head"/, 'the ears-less guinea pig face');
  assert.match(splashMarkup, /class="splash-sr">Wheekly</, 'the hidden accessible name');
  assert.ok(html.indexOf('id="splash"') < html.indexOf('class="skip"'), 'the splash comes first');
  /* A splash built by main.js would arrive after the first paint, which is the
     flash it exists to prevent. */
  assert.doesNotMatch(main, /createElement\('div'\)[^;]*splash/, 'main.js does not build the splash');
});

test('the start screen paints with tokens, never a raw colour', () => {
  const offenders = [];
  styleBlock.split('\n').forEach((line, i) => {
    const bare = line.replace(/var\(--[\w-]+,\s*#[0-9a-fA-F]{3,8}\)/g, '');
    if (/#[0-9a-fA-F]{3,8}\b/.test(bare)) offenders.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepEqual(offenders, [], `raw colours in the splash styles:\n${offenders.join('\n')}`);
  assert.match(styleBlock, /#splash\{[^}]*background:var\(--bg/, 'the field is the palette background');
  assert.match(styleBlock, /#splash\{[^}]*color:var\(--text/, 'the word is the palette text');
  /* Dark palettes must not open on the cream field: theme-boot cannot run before
     the first paint of the inline block, so the system preference is the guess. */
  assert.match(styleBlock, /@media \(prefers-color-scheme:dark\)/, 'a dark first paint is guessed');
});

test('it waits 120 ms, fades in 160 ms, and calms down with reduced motion', () => {
  assert.match(styleBlock, /#splash\{[^}]*opacity:0;animation:splash-gate 1ms linear 120ms forwards/,
    'hidden until 120 ms, so a quick boot never flashes it');
  assert.match(styleBlock, /#splash\.is-done\{[^}]*transition:opacity 160ms/, 'leaves in a 160 ms fade');
  assert.match(styleBlock, /@media \(prefers-reduced-motion:no-preference\)\{#splash \.splash-inner\{animation:splash-breathe/,
    'the breathing is opt-in');
  assert.match(styleBlock, /@media \(prefers-reduced-motion:reduce\)\{#splash\{animation:splash-gate 1ms linear 120ms forwards!important\}/,
    'reduced motion keeps the gate (app.css turns every animation off)');
  assert.match(main, /function dismissSplash\(\)/, 'main.js owns the removal');
  assert.match(main, /el\.remove\(\)/, 'the node leaves the DOM after use');
  assert.match(main, /if \(visibleFor < 90\) \{ el\.remove\(\); return; \}/,
    'a splash seen for a few dozen ms goes without a fade');
  assert.match(main, /if \(!\(await openDatabase\(\)\)\) \{ dismissSplash\(\); return; \}/,
    'the Retry screen replaces it when the database is blocked');
});

test('app.css arrives without blocking the first paint', () => {
  assert.match(html, /<link rel="preload" href="\.\/app\.css" as="style">/);
  assert.match(html, /<link rel="stylesheet" href="\.\/app\.css" id="app-css" media="print">/);
  assert.match(html, /<noscript><link rel="stylesheet" href="\.\/app\.css"><\/noscript>/, 'no-JS still styled');
  const boot = readFileSync(join(appDir, 'js/theme-boot.js'), 'utf8');
  assert.match(boot, /getElementById\('app-css'\)[\s\S]*media = 'all'/, 'theme-boot switches it on');
  assert.ok(html.indexOf('js/theme-boot.js') < html.indexOf('js/main.js'), 'boot before the app module');
});

test('the manifest promises the same name and field as the splash', () => {
  assert.equal(manifest.name, 'Wheekly', 'the native splash shows the brand, not a sentence');
  assert.equal(manifest.short_name, 'Wheekly');
  const bg = css.match(/:root\{[\s\S]*?--bg:(#[0-9a-fA-F]{6});/)[1];
  assert.equal(manifest.background_color.toUpperCase(), bg.toUpperCase(),
    'the Android splash field is the Cream background the start screen paints');
  assert.equal(manifest.theme_color.toUpperCase(), bg.toUpperCase());
  const icon = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
  assert.ok(icon, 'a 512 any-purpose icon feeds the native splash');
  assert.ok(existsSync(join(appDir, icon.src)), 'and the file is there');
});

const startup = [...html.matchAll(/<link rel="apple-touch-startup-image" href="\.\/([^"]+)" media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: ([23])\)">/g)];

test('iOS gets startup images for the current iPhones', () => {
  assert.ok(startup.length >= 4 && startup.length <= 8, `${startup.length} startup images, kept few`);
  for (const [, file, w, h, dpr] of startup) {
    const path = join(appDir, file);
    assert.ok(existsSync(path), `${file} exists`);
    const buf = readFileSync(path);
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${file} is a PNG`);
    /* The media query is in CSS pixels; the image must be one pixel per device
       pixel of that screen, which is what iOS draws it at. */
    assert.equal(buf.readUInt32BE(16), Number(w) * Number(dpr), `${file} is ${w} x ${dpr} px wide`);
    assert.equal(buf.readUInt32BE(20), Number(h) * Number(dpr), `${file} is ${h} x ${dpr} px tall`);
    assert.ok(statSync(path).size < 60 * 1024, `${file} stays under 60 Ko`);
  }
  assert.equal(manifest.name, 'Wheekly', 'and apple-mobile-web-app-title is the same word');
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Wheekly">/);
  /* Not in APP_SHELL on purpose: they are ~45 Ko each and iOS loads the one it
     needs at launch, before any page script runs. */
  for (const [, file] of startup) assert.ok(!sw.includes(`'./${file}'`), `${file} is not precached`);
});

test('the offline page wears the same lockup', () => {
  assert.match(offline, /class="offline-word">Wheekly</);
  assert.match(offline, /class="af-head"/);
  assert.match(offline, /\.offline-mark\{width:96px;height:96px/);
});
