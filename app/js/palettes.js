/* Wheekly — palettes.js
   Theme palettes and colour maths. Plain (non-module) script on purpose:
   index.html loads it before theme-boot.js so the palette can be applied
   before the first paint, and the unit tests load it with `new Function`. */
(function () {
  'use strict';

  /* Every token a palette must define. app.css reads these as CSS variables. */
  const TOKENS = [
    'bg', 'bgAlt', 'surface', 'surfaceAlt', 'text', 'textSoft', 'border', 'borderStrong',
    'accent', 'accentInk', 'accentSoft', 'accentSoftInk',
    'primary', 'primaryInk',
    'ok', 'okSoft', 'okInk', 'warn', 'warnSoft', 'warnInk',
    'danger', 'dangerSoft', 'dangerInk',
    'tab', 'grid', 'shadow', 'overlay',
  ];

  /* Palettes: soft, warm, never pure black. `dark:true` flips the
     `color-scheme` property so form controls and scrollbars follow. */
  const PALETTES = {
    cream: {
      name: 'Cream & rose',
      dark: false,
      bg: '#FDF7F0', bgAlt: '#F4EADF', surface: '#FFFDFB', surfaceAlt: '#FBF3EA',
      text: '#3B2A22', textSoft: '#6B5449', border: '#E6D7C9', borderStrong: '#9A8474',
      accent: '#A24F52', accentInk: '#FFFFFF', accentSoft: '#F8DCDA', accentSoftInk: '#7A3437',
      primary: '#5C4033', primaryInk: '#FFFDFB',
      ok: '#4E6B4A', okSoft: '#E6EFE2', okInk: '#33502F',
      warn: '#8A5A2B', warnSoft: '#FBEBD8', warnInk: '#64401C',
      danger: '#9C4A45', dangerSoft: '#FAE4E1', dangerInk: '#742F2B',
      tab: '#6A5247', grid: '#EADCCF',
      shadow: '92, 64, 51', overlay: '62, 44, 36',
    },
    sage: {
      name: 'Sage',
      dark: false,
      bg: '#F6F7F0', bgAlt: '#EAEDE0', surface: '#FDFEFA', surfaceAlt: '#F2F5EA',
      text: '#2E352B', textSoft: '#59614F', border: '#DBDFCE', borderStrong: '#87907A',
      accent: '#55704F', accentInk: '#FFFFFF', accentSoft: '#E3EADC', accentSoftInk: '#3C5237',
      primary: '#3F4A37', primaryInk: '#FBFCF6',
      ok: '#4D6B45', okSoft: '#E5EEE1', okInk: '#33502D',
      warn: '#8A5F2A', warnSoft: '#F9EDDA', warnInk: '#65421A',
      danger: '#9B4A44', dangerSoft: '#F9E5E2', dangerInk: '#73302B',
      tab: '#5F6656', grid: '#E2E6D7',
      shadow: '54, 68, 48', overlay: '40, 48, 36',
    },
    lavender: {
      name: 'Lavender',
      dark: false,
      bg: '#F8F5FA', bgAlt: '#EDE7F1', surface: '#FFFDFF', surfaceAlt: '#F6F0F9',
      text: '#322C3A', textSoft: '#5F566B', border: '#E2DAE8', borderStrong: '#93899E',
      accent: '#6A5080', accentInk: '#FFFFFF', accentSoft: '#EAE2F1', accentSoftInk: '#4B365D',
      primary: '#4A3D55', primaryInk: '#FCFAFF',
      ok: '#4E6B4A', okSoft: '#E6EFE2', okInk: '#33502F',
      warn: '#8A5A2B', warnSoft: '#FBEBD8', warnInk: '#64401C',
      danger: '#96474F', dangerSoft: '#F9E5E7', dangerInk: '#6F2E35',
      tab: '#635A6E', grid: '#E8E0EE',
      shadow: '70, 58, 82', overlay: '48, 40, 56',
    },
    apricot: {
      name: 'Apricot',
      dark: false,
      bg: '#FEF6EC', bgAlt: '#F8E9D6', surface: '#FFFCF7', surfaceAlt: '#FDF2E4',
      text: '#3C2B20', textSoft: '#6E5645', border: '#EEDBC5', borderStrong: '#9C8268',
      accent: '#A65A32', accentInk: '#FFFFFF', accentSoft: '#FBE3CE', accentSoftInk: '#7A3D1C',
      primary: '#5C4030', primaryInk: '#FFF9F2',
      ok: '#4F6B46', okSoft: '#E7EFE2', okInk: '#34502E',
      warn: '#8A5A2B', warnSoft: '#FAEAD5', warnInk: '#64401C',
      danger: '#9C4A42', dangerSoft: '#FAE4E0', dangerInk: '#742F29',
      tab: '#6D5443', grid: '#F0E0CC',
      shadow: '96, 64, 44', overlay: '62, 44, 32',
    },
    dusk: {
      name: 'Dusk',
      dark: true,
      bg: '#272120', bgAlt: '#322A28', surface: '#352D2A', surfaceAlt: '#3C332F',
      text: '#F5EADF', textSoft: '#CDBAA8', border: '#4B403B', borderStrong: '#8F8074',
      accent: '#F0A9A6', accentInk: '#2A2321', accentSoft: '#4A3435', accentSoftInk: '#F7C9C6',
      primary: '#EFC9A6', primaryInk: '#2A2321',
      ok: '#B9D3B0', okSoft: '#36432F', okInk: '#D7E8D0',
      warn: '#E7BE8E', warnSoft: '#4A3A28', warnInk: '#F6DCBB',
      danger: '#F0A79F', dangerSoft: '#4A302E', dangerInk: '#F8C9C3',
      tab: '#D3BEAC', grid: '#4A3F3A',
      shadow: '0, 0, 0', overlay: '12, 9, 8',
    },
  };

  /* ---------------- colour maths (pure) ---------------- */
  function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '').trim();
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    if (!/^[0-9a-f]{6}$/i.test(full)) return null;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function luminance(rgb) {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a, b) {
    const la = luminance(typeof a === 'string' ? hexToRgb(a) : a);
    const lb = luminance(typeof b === 'string' ? hexToRgb(b) : b);
    const hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function mix(a, b, t) {
    const A = typeof a === 'string' ? hexToRgb(a) : a;
    const B = typeof b === 'string' ? hexToRgb(b) : b;
    if (!A || !B) return null;
    return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
  }

  /**
   * Push `fg` toward white or black until it reaches `min` contrast on `bg`.
   * Returns the adjusted hex (or the original if it already passes).
   */
  function ensureContrast(fg, bg, min = 4.5) {
    let out = fg;
    if (contrast(out, bg) >= min) return out;
    const toWhite = contrast('#FFFFFF', bg) >= contrast('#000000', bg);
    for (let i = 1; i <= 50; i++) {
      out = mix(fg, toWhite ? '#FFFFFF' : '#000000', i / 50);
      if (contrast(out, bg) >= min) return out;
    }
    return out;
  }

  /** Darken (light themes) or lighten (dark themes) a colour to be readable. */
  function readableOn(bg, fg, min = 4.5) {
    return ensureContrast(fg, bg, min);
  }

  /**
   * Derive a full palette from one custom accent colour.
   * Hue is kept; lightness is clamped so accent text and soft states stay
   * above 4.5:1 — an almost-yellow pick can never become unreadable.
   */
  function customPalette(hex, mode = 'light') {
    const base = hexToRgb(hex) ? rgbToHex(hexToRgb(hex)) : (mode === 'dark' ? '#F0A9A6' : '#A24F52');
    const dark = mode === 'dark';
    const skin = dark ? PALETTES.dusk : PALETTES.cream;
    const accent = ensureContrast(base, skin.bg, 4.5);
    const accentOnSurface = ensureContrast(accent, skin.surface, 4.5);
    const accentSoft = mix(accent, skin.bg, dark ? 0.72 : 0.86);
    const accentSoftInk = ensureContrast(mix(accent, dark ? '#FFFFFF' : '#000000', dark ? 0.35 : 0.28), accentSoft, 4.5);
    const accentInk = contrast('#FFFFFF', accentOnSurface) >= contrast('#231B19', accentOnSurface) ? '#FFFFFF' : '#231B19';
    return {
      name: 'Custom',
      dark,
      custom: true,
      ...skin,
      accent: accentOnSurface,
      accentInk,
      accentSoft,
      accentSoftInk,
    };
  }

  /** All palettes plus a custom one (if an accent is set). */
  function paletteFor(id, custom, mode) {
    if (id === 'custom' && custom) return customPalette(custom, mode === 'dark' ? 'dark' : 'light');
    return PALETTES[id] || PALETTES.cream;
  }

  /** CSS custom properties for a palette; `--<token-kebab>` values. */
  function cssVars(palette) {
    const out = {};
    for (const key of TOKENS) {
      const value = palette[key];
      if (value == null) continue;
      const name = '--' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
      if (key === 'shadow' || key === 'overlay') out[name + '-rgb'] = value;
      else out[name] = value;
    }
    return out;
  }

  const api = { TOKENS, PALETTES, hexToRgb, rgbToHex, luminance, contrast, mix, ensureContrast, customPalette, paletteFor, cssVars };
  globalThis.WHEEKLY_PALETTES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
