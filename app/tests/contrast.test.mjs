/* Wheekly — contrast tests
   WCAG 2.x contrast for every palette and every text/background pair the UI
   actually uses. Normal text ≥ 4.5:1; large text and interface elements
   (icons, control outlines) ≥ 3:1. A custom accent is clamped by the palette
   code, so an extreme pick must still pass. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
new Function(readFileSync(join(here, '..', 'js', 'palettes.js'), 'utf8'))();
const {
  PALETTES, TOKENS, contrast, customPalette, paletteFor,
} = globalThis.WHEEKLY_PALETTES;

/* [foreground token, background token, minimum, label] */
const TEXT_PAIRS = [
  ['text', 'bg', 4.5],
  ['text', 'bgAlt', 4.5],
  ['text', 'surface', 4.5],
  ['textSoft', 'bg', 4.5],
  ['textSoft', 'bgAlt', 4.5],
  ['textSoft', 'surface', 4.5],
  ['accent', 'bg', 4.5],
  ['accent', 'surface', 4.5],
  ['accentInk', 'accent', 4.5],
  ['accentSoftInk', 'accentSoft', 4.5],
  ['primaryInk', 'primary', 4.5],
  ['okInk', 'okSoft', 4.5],
  ['warnInk', 'warnSoft', 4.5],
  ['dangerInk', 'dangerSoft', 4.5],
  ['ok', 'surface', 4.5],
  ['warn', 'surface', 4.5],
  ['danger', 'surface', 4.5],
  ['tab', 'surface', 4.5],
  ['tab', 'bg', 4.5],
];

/* Interface elements: outlines and emphasis, 3:1 is the WCAG floor. */
const UI_PAIRS = [
  ['borderStrong', 'surface', 3],
  ['borderStrong', 'bg', 3],
  ['accent', 'bg', 3],
  ['accent', 'surface', 3],
  ['accentSoft', 'bg', 1.05],
];

function checkPalette(label, palette) {
  for (const token of TOKENS) {
    assert.ok(palette[token] != null && palette[token] !== '', `${label}: missing token ${token}`);
  }
  for (const [fg, bg, min] of [...TEXT_PAIRS, ...UI_PAIRS]) {
    const ratio = contrast(palette[fg], palette[bg]);
    assert.ok(
      ratio >= min,
      `${label}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1 (needs ${min}:1)`,
    );
  }
}

test('every built-in palette meets WCAG AA for text and AA non-text for controls', () => {
  for (const [id, palette] of Object.entries(PALETTES)) checkPalette(id, palette);
});

test('custom accents are clamped and always readable', () => {
  const picks = ['#FFF200', '#FFFFFF', '#000000', '#00E5FF', '#FF00AA', '#7A5230', '#C0C0C0'];
  for (const mode of ['light', 'dark']) {
    for (const hex of picks) {
      const palette = customPalette(hex, mode);
      checkPalette(`custom ${hex} ${mode}`, palette);
      assert.ok(palette.dark === (mode === 'dark'), 'custom palette keeps its mode');
    }
  }
});

test('custom accent keeps a recognisable hue instead of collapsing to grey', () => {
  const p = customPalette('#B0453F', 'light');
  const rgb = p.accent.match(/[0-9A-F]{2}/gi).map((h) => parseInt(h, 16));
  assert.ok(rgb[0] > rgb[1] && rgb[0] > rgb[2], `accent ${p.accent} should still read as red`);
});

test('the late-care pill keeps WCAG text contrast in every palette', () => {
  /* Amber pill (warnInk on warnSoft) replaced the red danger chip. The same
     pair backs .pill.over and .due-line.overdue in app.css. */
  for (const [id, palette] of Object.entries(PALETTES)) {
    const ratio = contrast(palette.warnInk, palette.warnSoft);
    assert.ok(ratio >= 4.5, `${id}: late pill is ${ratio.toFixed(2)}:1`);
  }
});

test('custom accents never break the late-care pill', () => {
  for (const mode of ['light', 'dark']) {
    const palette = customPalette('#B0453F', mode);
    const ratio = contrast(palette.warnInk, palette.warnSoft);
    assert.ok(ratio >= 4.5, `custom ${mode}: late pill is ${ratio.toFixed(2)}:1`);
  }
});

test('the pig checkbox stays readable in every palette', () => {
  /* .pig-check: checked row paints accentSoft, the box paints accentInk on
     accent, the initial paints accentSoftInk on surface. */
  for (const [id, palette] of Object.entries(PALETTES)) {
    assert.ok(contrast(palette.accentInk, palette.accent) >= 4.5, `${id}: box check`);
    assert.ok(contrast(palette.accentSoftInk, palette.surface) >= 4.5, `${id}: checked initial`);
    assert.ok(contrast(palette.text, palette.surface) >= 4.5, `${id}: unchecked name`);
    assert.ok(contrast(palette.borderStrong, palette.surface) >= 3, `${id}: box outline`);
  }
});

test('paletteFor falls back to cream and honours a stored custom accent', () => {
  assert.equal(paletteFor('nope').name, PALETTES.cream.name);
  assert.equal(paletteFor('custom', '#55704F', 'light').custom, true);
  assert.equal(paletteFor('custom', null, 'dark').name, PALETTES.cream.name);
});
