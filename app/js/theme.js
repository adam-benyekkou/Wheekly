/* Wheekly — theme.js
   Reading and changing the appearance after boot. The palette table and the
   colour maths live in palettes.js (plain script, loaded before paint); this
   module is the small API the UI and the settings view talk to. */
const KEY = 'wheekly.theme';
const api = globalThis.WHEEKLY_PALETTES;

export const DEFAULT_THEME = { palette: 'cream', custom: '#A24F52' };
export const PALETTE_IDS = ['cream', 'sage', 'lavender', 'apricot', 'dusk'];

/* Polarity belongs to the palette: Dusk is the one dark skin. Nothing in the UI
   lets a person set it, so a stored `mode` from an older build is ignored. */
export function modeOf(palette) {
  return palette === 'dusk' ? 'dark' : 'light';
}

export function getTheme() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    const palette = PALETTE_IDS.includes(saved.palette) || saved.palette === 'custom' ? saved.palette : DEFAULT_THEME.palette;
    return {
      palette,
      custom: /^#[0-9a-f]{6}$/i.test(saved.custom || '') ? saved.custom : DEFAULT_THEME.custom,
      mode: modeOf(palette),
    };
  } catch {
    return { palette: DEFAULT_THEME.palette, custom: DEFAULT_THEME.custom, mode: modeOf(DEFAULT_THEME.palette) };
  }
}

export function paletteOf(theme = getTheme()) {
  return api.paletteFor(theme.palette, theme.custom, modeOf(theme.palette));
}

/** Apply a theme to <html> + the theme-color meta. Returns the applied state. */
export function applyTheme(theme) {
  const root = document.documentElement;
  const mode = modeOf(theme.palette);
  const palette = api.paletteFor(theme.palette, theme.custom, mode);
  for (const [name, value] of Object.entries(api.cssVars(palette))) root.style.setProperty(name, value);
  root.style.setProperty('color-scheme', palette.dark ? 'dark' : 'light');
  root.dataset.palette = theme.palette;
  root.dataset.mode = palette.dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', palette.bg);
  return { theme: { ...theme, mode }, mode, dark: !!palette.dark, palette };
}

export function setTheme(patch = {}) {
  const next = { ...getTheme(), ...patch };
  if (!PALETTE_IDS.includes(next.palette) && next.palette !== 'custom') next.palette = 'cream';
  if (!/^#[0-9a-f]{6}$/i.test(next.custom)) next.custom = DEFAULT_THEME.custom;
  next.mode = modeOf(next.palette);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: theme still applies for this visit */ }
  const applied = applyTheme(next);
  document.dispatchEvent(new CustomEvent('wheekly:theme', { detail: applied }));
  return applied;
}

/** Custom accent preview without committing it. */
export function previewAccent(hex, mode) {
  return api.customPalette(hex, mode);
}

/** WCAG contrast, from the palette module. Lazy so import order cannot bite. */
export const contrast = (a, b) => globalThis.WHEEKLY_PALETTES.contrast(a, b);
