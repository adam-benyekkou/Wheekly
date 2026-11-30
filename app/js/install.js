/* Wheekly — install.js
   The browser fires `beforeinstallprompt` once, early, and only if the app is
   installable. We keep that event so the discreet Settings row can show the
   real prompt later, instead of a dead button. Nothing is shown automatically:
   an install banner that appears on its own is the opposite of calm. */

let deferred = null;
let installed = false;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
    document.dispatchEvent(new CustomEvent('wheekly:installable'));
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    document.dispatchEvent(new CustomEvent('wheekly:installed'));
  });
}

/** True when the browser offered a real prompt we can replay. */
export function canInstall() {
  return !!deferred && !isStandalone();
}

/** Running from the home screen (standalone display mode). */
export function isStandalone() {
  try {
    return installed
      || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  } catch { return false; }
}

/** Show the browser's own install prompt. Resolves to 'accepted' | 'dismissed' | null. */
export async function promptInstall() {
  if (!deferred) return null;
  const event = deferred;
  deferred = null;
  try {
    event.prompt();
    const choice = await event.userChoice;
    return choice && choice.outcome ? choice.outcome : null;
  } catch {
    return null;
  }
}
