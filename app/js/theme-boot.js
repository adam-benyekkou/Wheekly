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
      mode: ['light', 'dark', 'system'].indexOf(saved.mode) >= 0 ? saved.mode : 'system',
    };
  }

  function resolveMode(mode) {
    if (mode === 'dark' || mode === 'light') return mode;
    try { return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { return 'light'; }
  }

  function apply(theme) {
    if (!api) return theme;
    var mode = resolveMode(theme.mode);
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

  applyDensity();
  var applied = apply(read());
  globalThis.__WHEEKLY_THEME = applied;

  /* Follow the OS while the user keeps the "follow system" choice. */
  try {
    var mq = matchMedia('(prefers-color-scheme: dark)');
    var onChange = function () { if (read().mode === 'system') apply(read()); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch (e) { /* matchMedia unavailable: the saved mode still applies */ }
})();
