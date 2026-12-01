/* Wheekly — bloburls.js
   One registry of the object URLs a render created, so the next render can
   revoke them and a long session never leaks a Blob. Kept apart from ui.js so
   pure renderers (avatar.js) can use it under `node --test`. */

let liveUrls = [];

export function blobURL(blob) {
  if (!blob) return '';
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
  const url = URL.createObjectURL(blob);
  liveUrls.push(url);
  return url;
}

export function revokeUrls() {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    liveUrls.forEach((u) => URL.revokeObjectURL(u));
  }
  liveUrls = [];
}

/** Test hook: how many URLs are currently held. */
export function liveUrlCount() {
  return liveUrls.length;
}
