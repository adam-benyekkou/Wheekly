/* Wheekly — lang-boot.js
   A classic blocking script, like theme-boot.js: the saved language is on
   <html lang> before the first pixel is drawn, so the page never jumps from
   one language to another once main.js loads. Same rule as i18n/index.js:
   a saved preference wins, "system" follows the phone, anything else is
   English. The CSP forbids inline scripts, hence a file. */
(function () {
  'use strict';
  var root = document.documentElement;
  var pref = 'en';
  try {
    var saved = localStorage.getItem('wheekly.lang');
    if (saved === 'fr' || saved === 'en' || saved === 'system') pref = saved;
  } catch (e) { /* storage blocked: English, as intended */ }

  var lang = pref;
  if (pref === 'system') {
    var list = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    lang = list.some(function (tag) { return /^fr\b/i.test(String(tag || '')); }) ? 'fr' : 'en';
  }

  root.lang = lang === 'fr' ? 'fr-FR' : 'en-GB';
  root.setAttribute('data-lang', lang);
})();
