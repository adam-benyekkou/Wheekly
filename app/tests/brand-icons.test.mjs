/* Wheekly — the B2 icon and favicon as files, not as intentions.
   PNGs must decode with the size the manifest promises, the favicon must be
   linked in the shell, and the maskable icon must keep its ink inside the 80 %
   safe circle. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');
const iconsDir = join(appDir, 'icons');
const root = join(appDir, '..');

/** Minimal PNG header read: signature + IHDR dimensions. */
function pngSize(file) {
  const buf = readFileSync(file);
  const sig = buf.subarray(0, 8).toString('hex');
  assert.equal(sig, '89504e470d0a1a0a', `${file} is a PNG`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${file} starts with IHDR`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

test('every PNG icon decodes and matches the size the manifest promises', () => {
  const expected = {
    'icon-192.png': 192,
    'icon-512.png': 512,
    'maskable-512.png': 512,
    'apple-touch-icon.png': 180,
    'favicon-32.png': 32,
    'favicon-16.png': 16,
  };
  for (const [name, size] of Object.entries(expected)) {
    const { width, height } = pngSize(join(iconsDir, name));
    assert.equal(width, size, `${name} width`);
    assert.equal(height, size, `${name} height`);
  }
});

test('the manifest points at real files with the right purpose', () => {
  const manifest = JSON.parse(readFileSync(join(appDir, 'manifest.webmanifest'), 'utf8'));
  const bySrc = Object.fromEntries(manifest.icons.map((i) => [i.src.replace('./', ''), i]));
  assert.equal(bySrc['icons/icon-192.png'].sizes, '192x192');
  assert.equal(bySrc['icons/icon-512.png'].sizes, '512x512');
  assert.equal(bySrc['icons/maskable-512.png'].purpose, 'maskable');
  for (const icon of manifest.icons) {
    const { width } = pngSize(join(appDir, icon.src.replace('./', '')));
    assert.equal(`${width}x${width}`, icon.sizes, `${icon.src} matches its declared size`);
  }
  assert.equal(manifest.theme_color, '#FDF7F0', 'the header still matches the Cream field');
  assert.equal(manifest.background_color, '#FDF7F0');
});

test('the maskable icon keeps its ink inside the 80 % safe circle', () => {
  const svg = readFileSync(join(iconsDir, 'app-icon-maskable.svg'), 'utf8');
  const halo = svg.match(/<circle cx="256" cy="256" r="([\d.]+)"/);
  assert.ok(halo, 'the maskable icon carries one centred halo');
  assert.ok(Number(halo[1]) <= 204.8, `halo r=${halo[1]} fits the 204.8 safe radius`);
  assert.match(svg, /<rect width="512" height="512" fill="var\(--wp-bg/, 'full bleed, no rounded corner');

  const anyIcon = readFileSync(join(iconsDir, 'app-icon.svg'), 'utf8');
  assert.match(anyIcon, /rx="118"/, 'the any-purpose icon keeps its rounded square');
});

test('the shell links the SVG favicon with PNG fallbacks', () => {
  const html = readFileSync(join(appDir, 'index.html'), 'utf8');
  assert.match(html, /<link rel="icon" href="\.\/icons\/favicon\.svg" type="image\/svg\+xml">/);
  assert.match(html, /<link rel="icon" href="\.\/icons\/favicon-32\.png" sizes="32x32" type="image\/png">/);
  assert.match(html, /<link rel="icon" href="\.\/icons\/favicon-16\.png" sizes="16x16" type="image\/png">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/icons\/apple-touch-icon\.png">/);
  assert.match(html, /class="brand-mark"[^>]*><svg class="avatar-face"/, 'the header shows the face');
});

test('the new icon files are in the app shell, and the version moved', () => {
  const sw = readFileSync(join(appDir, 'sw.js'), 'utf8');
  for (const file of ['./icons/favicon.svg', './icons/favicon-32.png', './icons/favicon-16.png',
    './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
    './icons/apple-touch-icon.png']) {
    assert.ok(sw.includes(`'${file}'`), `${file} is precached`);
  }
  const version = sw.match(/CACHE_VERSION = 'wheekly-v([\d.]+)'/)[1];
  /* The exact patch number moves with every ship: only the floor is pinned,
     so a bump never breaks the icon guard. */
  const [maj, min, patch] = version.split('.').map(Number);
  assert.ok(maj > 1 || (maj === 1 && (min > 6 || (min === 6 && patch >= 49))), `version ${version} is newer than 1.6.49`);
});

test('the brand sources stay vector, under 4 Ko, and share one drawing', () => {
  const dir = join(root, 'docs/design/brand/b2-sans-oreilles');
  for (const name of ['logo.svg', 'logo-mono.svg', 'icon-app.svg', 'icon-app-maskable.svg',
    'favicon.svg', 'elements/avatar.svg']) {
    const file = join(dir, name);
    const size = statSync(file).size;
    assert.ok(size < 4096, `${name} is ${size} o`);
    const svg = readFileSync(file, 'utf8');
    assert.match(svg, /viewBox="0 0 \d+ \d+"/, `${name} has a viewBox`);
    assert.match(svg, /<title id="wt">/, `${name} is labelled`);
  }
  const icon = readFileSync(join(iconsDir, 'app-icon.svg'), 'utf8');
  assert.equal(icon, readFileSync(join(dir, 'icon-app.svg'), 'utf8'),
    'app/icons/app-icon.svg carries the same drawing as the brand source');
});
