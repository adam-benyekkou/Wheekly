/* Wheekly — views/pigs.js */
import { getPigs, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead } from '../ui.js';
import { weightSummary, fmtGrams, fmtDate, plural, ageLabel } from '../model.js';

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
        <span class="meta">${age ? esc(age) + ' · ' : ''}${sum.latest ? fmtGrams(sum.latest.grams) + ' g' : 'no weight yet'}</span></span>
      <span class="last">${sum.latest ? `<b>${esc(fmtDate(sum.latest.at))}</b><span>last weigh-in</span>` : '<span class="pill due">new</span>'}</span>
    </a>`);
  }
  return `${pageHead('Your herd', 'Pigs', plural(pigs.length, 'pig', 'pigs') + ' in your log')}
    <div class="btn-row" style="margin:0 0 16px"><button class="btn block" data-action="open-pig-form">${icon('plus')} Add a pig</button></div>
    ${pigs.length ? `<div class="pig-list">${rows.join('')}</div>` : `<div class="empty"><span class="empty-art">${icon('pig')}</span>No pigs yet. Add the first one — a name and a photo is plenty.</div>`}
    <p class="notice">A pig's profile keeps its own weight history, care tasks, symptom photos and vet visits together.</p>`;
}
