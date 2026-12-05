/* Wheekly — views/onboarding.js
   First launch: a database with no pig at all. One idea, one gesture.
   Design B, "Operate": no card grid, no marketing hero — the B2 face, one
   sentence, one button, and a plain line saying what the app keeps. It is a
   *view*, not a route: Home renders it in place of its usual self while the
   `pigs` store is empty, so the router, the tab bar and the badge are
   untouched, and the moment one pig exists Home is itself again. The empty
   states of Care and Weigh ("a concern but no pig left") are left alone. */
import { esc } from '../text.js';
import { icon, faceSvg } from '../ui.js';
import { t } from '../i18n/index.js';

/** Markup for the zero-pig Home. Pure: rendered and asserted under node --test. */
export function onboardingHTML() {
  return `<div class="onboarding">
    <span class="onb-mark" aria-hidden="true">${faceSvg('onb-face')}</span>
    <h1 class="onb-title">${esc(t('home.start_title'))}</h1>
    <p class="onb-lede">${esc(t('home.start_body'))}</p>
    <button class="btn block onb-cta" type="button" data-action="open-pig-form">${icon('plus')} ${esc(t('home.add_first_pig'))}</button>
    <p class="onb-keeps">${esc(t('onboarding.keeps'))}</p>
    <p class="onb-restore"><button class="link-plain" type="button" data-action="pick-import">${esc(t('home.restore'))}</button></p>
  </div>`;
}
