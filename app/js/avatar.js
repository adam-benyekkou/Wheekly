/* Wheekly — avatar.js
   The one avatar for a Chon, used by every screen that names or pictures one.
   Pure markup: no DOM access, so `node --test` renders exactly what the app
   renders. A Chon with a photo gets the photo; one without gets the B2 head,
   tinted from their name so two Chons never look alike. */
import { esc } from './text.js';
import { blobURL } from './bloburls.js';

/* The B2 face on a 48 grid. Everything is a class so app.css owns the colours:
   the head follows --pig-tint (set per Chon below), the ink never changes, so
   the face stays readable on Cream and on Dusk. */
export function faceSvg(cls = 'avatar-face') {
  return `<svg class="${cls}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">`
    + '<circle class="af-disc" cx="24" cy="24" r="24"/>'
    + '<path class="af-head" d="M24 7.5C15.5 7.5 9 14.2 9 23s6.5 15.5 15 15.5S39 32.2 39 23 32.5 7.5 24 7.5Z"/>'
    + '<g class="af-blush"><ellipse cx="13.7" cy="28.4" rx="3.1" ry="1.95"/>'
    + '<ellipse cx="34.3" cy="28.4" rx="3.1" ry="1.95"/></g>'
    + '<path class="af-ink" fill-rule="evenodd" d="'
    + 'M15 21.7a2.75 2.75 0 1 0 5.5 0 2.75 2.75 0 1 0-5.5 0Z'
    + 'M15.75 20a.73.73 0 1 0 1.46 0 .73.73 0 1 0-1.46 0Z'
    + 'M27.5 21.7a2.75 2.75 0 1 0 5.5 0 2.75 2.75 0 1 0-5.5 0Z'
    + 'M28.25 20a.73.73 0 1 0 1.46 0 .73.73 0 1 0-1.46 0Z"/>'
    + '<path class="af-ink" d="M24 26.6c-2.2 0-3.5.6-3.5 1.4 0 .75 1.6 1.7 3.5 1.7s3.5-.95 3.5-1.7c0-.8-1.3-1.4-3.5-1.4Z"/>'
    + '<path class="af-line" d="M24 31.6c-1 1.25-2.2 1.2-2.8.25M24 31.6c1 1.25 2.2 1.2 2.8.25"/>'
    + '</svg>';
}

/* A stable hue per Chon: same name, same face, no stored state. Kept in the
   pale band (86 % lightness) so the brown ink keeps its contrast on any theme. */
function tint(name) {
  let h = 0;
  const s = name || '?';
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 360;
  return { face: `hsl(${h} 60% 86%)`, blush: `hsl(${h} 48% 66%)` };
}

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
  const a11y = opts.alt ? ` role="img" aria-label="${esc(name)}"` : ' aria-hidden="true"';
  const t = tint(name);
  const style = ` style="--pig-tint:${t.face};--pig-blush:${t.blush}"`;
  return `<span class="${cls}"${style}${a11y}>${faceSvg()}</span>`;
}
