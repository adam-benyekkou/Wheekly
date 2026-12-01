/* Wheekly — avatar.js
   The one avatar for a Chon, used by every screen that names or pictures one.
   Pure markup: no DOM access, so `node --test` renders exactly what the app
   renders. */
import { esc } from './text.js';
import { blobURL } from './bloburls.js';

/* Pass a pig ({ name, photo }). `size` is one of xs, sm, md, lg, xl; `cls` adds
   a hook class the caller needs. Decorative by default — the name always sits
   next to the avatar — and `alt: true` labels it when it stands alone. Photos
   lazy-load; their object URLs are revoked by revokeUrls() on the next render. */
export function pigAvatar(pig, size = '', opts = {}) {
  const cls = ['avatar', size, opts.cls].filter(Boolean).join(' ');
  const name = pig && pig.name ? String(pig.name).trim() : '';
  const photo = pig && typeof Blob !== 'undefined' && pig.photo instanceof Blob ? pig.photo : null;
  if (photo) {
    const alt = opts.alt ? name : '';
    return `<span class="${cls}"><img src="${blobURL(photo)}" alt="${esc(alt)}" loading="lazy" decoding="async"></span>`;
  }
  const initial = name ? name.charAt(0).toUpperCase() : '?';
  const a11y = opts.alt ? ` role="img" aria-label="${esc(name)}"` : ' aria-hidden="true"';
  return `<span class="${cls}"${a11y}>${esc(initial)}</span>`;
}
