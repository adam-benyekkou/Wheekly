/* Wheekly landing — one job: remember the language the visitor picked.
   English is the default page; French lives at ./fr/. The stored choice wins
   over the default, once per visit, so the two pages can never bounce. */
(function () {
  var KEY = 'wheekly.landing.lang';
  var GUARD = 'wheekly.landing.checked';
  var here = document.documentElement.lang === 'fr' ? 'fr' : 'en';

  var stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  if (stored !== 'en' && stored !== 'fr') stored = null;

  var base = document.body.getAttribute('data-base') || './';
  if (stored && stored !== here) {
    var once = false;
    try { once = sessionStorage.getItem(GUARD) === '1'; } catch (e) { /* ignore */ }
    if (!once) {
      try { sessionStorage.setItem(GUARD, '1'); } catch (e) { /* ignore */ }
      location.replace(stored === 'fr' ? base + 'fr/' : base);
      return;
    }
  }

  var links = document.querySelectorAll('[data-lang]');
  for (var i = 0; i < links.length; i++) {
    links[i].addEventListener('click', function () {
      try { localStorage.setItem(KEY, this.getAttribute('data-lang')); } catch (e) { /* ignore */ }
    });
  }
}());
