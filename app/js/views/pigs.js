/* Wheekly — views/pigs.js */
import { getPigs, weightsByPig } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead } from '../ui.js';
import { weightSummary, fmtGrams, fmtShort } from '../model.js';
import { t } from '../i18n/index.js';

/* The list answers "who is here?" only: no age (it lives on the pig's page)
   and nothing at all about weight until a first weigh-in exists. */
export async function viewPigs() {
  const pigs = await getPigs();
  const byPig = await weightsByPig();
  const rows = [];
  for (const pig of pigs) {
    const pts = byPig.get(pig.id) || [];
    const sum = weightSummary(pts);
    const meta = sum.latest ? `${fmtGrams(sum.latest.grams)} g` : '';
    const last = sum.latest
      ? `<span class="last"><b>${esc(fmtShort(sum.latest.at))}</b><span>${esc(t('pigs.last_weigh'))}</span></span>`
      : '';
    rows.push(`<a class="pig-row" href="#/pig/${esc(pig.id)}">
      ${pigAvatar(pig)}
      <span class="grow"><strong>${esc(pig.name)}</strong>
        ${meta ? `<span class="meta">${esc(meta)}</span>` : ''}</span>
      ${last}
    </a>`);
  }
  return `${pageHead(t('pigs.title'), t('pigs.count', { n: pigs.length }))}
    ${pigs.length ? `<div class="pig-list">${rows.join('')}</div>` : `<div class="empty"><span class="empty-art">${icon('pig')}</span>${esc(t('pigs.empty'))}</div>`}
    <div class="btn-row mt-16"><button class="btn block" data-action="open-pig-form">${icon('plus')} ${esc(t('pigs.add'))}</button></div>`;
}
