/* Wheekly — views/pigs.js */
import { getPigs, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead } from '../ui.js';
import { weightSummary, fmtGrams, fmtShort, ageLabel } from '../model.js';
import { t } from '../i18n/index.js';

export async function viewPigs() {
  const pigs = await getPigs();
  const rows = [];
  for (const pig of pigs) {
    const pts = await weightsFor(pig.id);
    const sum = weightSummary(pts);
    const age = ageLabel(pig.birthdate);
    rows.push(`<a class="pig-row" href="#/pig/${esc(pig.id)}">
      ${pigAvatar(pig)}
      <span class="grow"><strong>${esc(pig.name)}</strong>
        <span class="meta">${age ? esc(age) + ' · ' : ''}${sum.latest ? fmtGrams(sum.latest.grams) + ' g' : esc(t('pigs.no_weight'))}</span></span>
      <span class="last">${sum.latest ? `<b>${esc(fmtShort(sum.latest.at))}</b><span>${esc(t('pigs.last_weigh'))}</span>` : `<span class="pill due">${esc(t('pigs.new'))}</span>`}</span>
    </a>`);
  }
  return `${pageHead(t('pigs.title'), t('pigs.count', { n: pigs.length }))}
    <div class="btn-row mb-16"><button class="btn block" data-action="open-pig-form">${icon('plus')} ${esc(t('pigs.add'))}</button></div>
    ${pigs.length ? `<div class="pig-list">${rows.join('')}</div>` : `<div class="empty"><span class="empty-art">${icon('pig')}</span>${esc(t('pigs.empty'))}</div>`}
    <p class="notice">${esc(t('pigs.notice'))}</p>`;
}
