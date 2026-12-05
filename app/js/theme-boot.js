/* Wheekly — theme-boot.js
   Runs as a classic (blocking) script before the first paint, so the saved
   palette is on <html> before any pixel is drawn. No flash of the wrong
   theme, and no inline script (the CSP forbids it). */
(function () {
  'use strict';
  var KEY = 'wheekly.theme';
  var root = document.documentElement;
  var api = globalThis.WHEEKLY_PALETTES;

  function read() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved = {}; }
    return {
      palette: typeof saved.palette === 'string' ? saved.palette : 'cream',
      custom: typeof saved.custom === 'string' && /^#[0-9a-f]{6}$/i.test(saved.custom) ? saved.custom : '#A24F52',
    };
  }

  /* Polarity comes from the palette itself (Dusk is the only dark skin); an old
     saved `mode` is ignored on purpose, like in theme.js. */
  function modeOf(palette) {
    return palette === 'dusk' ? 'dark' : 'light';
  }

  function apply(theme) {
    if (!api) return theme;
    var mode = modeOf(theme.palette);
    var palette = api.paletteFor(theme.palette, theme.custom, mode);
    var vars = api.cssVars(palette);
    for (var name in vars) root.style.setProperty(name, vars[name]);
    root.style.setProperty('color-scheme', palette.dark ? 'dark' : 'light');
    root.setAttribute('data-palette', theme.palette);
    root.setAttribute('data-mode', palette.dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', palette.bg);
    return { theme: theme, mode: mode, dark: !!palette.dark, palette: palette };
  }

  /* Density is applied with the palette, before the first paint, so a compact
     screen never flashes its comfortable layout. */
  function applyDensity() {
    var value = 'comfortable';
    try {
      var saved = localStorage.getItem('wheekly.density');
      if (saved === 'compact' || saved === 'comfortable') value = saved;
    } catch (e) { /* storage blocked: comfortable */ }
    root.setAttribute('data-density', value);
  }

  /* app.css is fetched in parallel but kept out of the render-blocking chain
     (`media="print"`), so the start screen painted by the inline styles in
     index.html is the first thing on screen. Flip the sheet on once the palette
     tokens are on <html>: from here every screen is painted with them. */
  function enableStyles() {
    var link = document.getElementById('app-css');
    if (link && link.media !== 'all') link.media = 'all';
  }

  applyDensity();
  var applied = apply(read());
  enableStyles();
  globalThis.__WHEEKLY_THEME = applied;
})();
