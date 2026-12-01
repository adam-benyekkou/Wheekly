/* Wheekly — empty states that are also words on screen.
   Pure (text.js + i18n only, no DOM) so `node --test` renders the exact
   markup the app shows. One rule each:

   - a pig with no weigh-in says so on its page, and only there: the list
     card stays silent about weight until a first number exists;
   - "nothing to do today" is a title and a way forward, nothing else. */
import { esc } from './text.js';
import { t } from './i18n/index.js';

/** True when this pig has never been weighed. */
export const notWeighed = (sum) => !sum || sum.latest == null;

/** The pill shown on a pig's page until a first weigh-in exists. */
export function notWeighedPill(sum) {
  if (!notWeighed(sum)) return '';
  return `<span class="pill not-weighed">${esc(t('pigs.new'))}</span>`;
}

/** Today with nothing due: the title alone, then a quiet way to weigh. */
export function calmTodayCard(iconLeaf) {
  return `<div class="card calm-card mt-26">
      <span class="empty-art" aria-hidden="true">${iconLeaf}</span>
      <b>${esc(t('home.nothing_title'))}</b>
      <a class="link-plain calm-weigh" href="#/weigh">${esc(t('pig.weigh'))}</a>
    </div>`;
}
