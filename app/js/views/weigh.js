/* Wheekly — views/weigh.js
   Herd flow: type the number, tap who it was. The field is focused and the
   pigs are big targets, because this is done with one hand and a wriggling pig. */
import { db, getPigs, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, $, deltaChip, weightChart, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtDate, todayISO } from '../model.js';
import { t, localeTag } from '../i18n/index.js';

export async function viewWeigh() {
  const pigs = await getPigs();
  if (!pigs.length) {
    return `${pageHead(t('weigh.title'), t('weigh.sub_empty'))}
      <div class="empty"><span class="empty-art">${icon('scale')}</span>${esc(t('weigh.sub_empty'))}<br><br><button class="btn sm" data-action="open-pig-form">${icon('plus')} ${esc(t('weigh.add_pig'))}</button></div>`;
  }
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const preselect = params.get('pig') || '';
  return `${pageHead(t('weigh.who'), t('weigh.tap_pig'))}
    <div class="weigh-card">
      <div class="pig-choose">
        ${pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}" aria-label="${esc(t('weigh.save_aria', { name: p.name }))}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('')}
      </div>
      <label class="sr-only" for="grams">${esc(t('weigh.grams_label'))}</label>
      <div class="grams-wrap">
        <input class="grams-input" id="grams" type="number" inputmode="numeric" pattern="[0-9]*" min="50" max="3000" step="1" placeholder="0" enterkeyhint="done" autocomplete="off">
        <span class="unit" aria-hidden="true">g</span>
      </div>
      <details class="details weigh-more">
        <summary>${esc(t('weigh.backdate'))}</summary>
        <div class="field mt-8"><label for="weigh-date">${esc(t('common.date'))}</label><input id="weigh-date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
      </details>
    </div>
    <div id="weigh-feedback" class="weigh-feedback" role="status" aria-live="polite"></div>
    <p class="notice">${esc(t('weigh.notice'))}</p>
    <div class="section">
      <div class="section-head"><h2>${esc(t('weigh.today_entries'))}</h2></div>
      <div class="card" id="weigh-today"><span class="tiny muted">${esc(t('weigh.nothing_today'))}</span></div>
    </div>`;
}

export async function renderWeighToday() {
  const box = $('#weigh-today');
  if (!box) return;
  const pigs = await getPigs();
  const byId = new Map(pigs.map((p) => [p.id, p]));
  const all = await db.all('weights');
  const todays = all.filter((w) => w.at === todayISO()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!todays.length) { box.innerHTML = `<span class="tiny muted">${esc(t('weigh.nothing_today'))}</span>`; return; }
  box.innerHTML = `<ul class="log-list">${todays.map((w) => {
    const p = byId.get(w.pigId);
    return `<li class="log-item">${pigAvatar(p || { name: '?' }, 'sm')}<span class="when"><b>${esc(p ? p.name : t('weigh.unknown_pig'))}</b><span>${esc(new Date(w.createdAt).toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' }))}</span></span><span class="val">${fmtGrams(w.grams)} g</span></li>`;
  }).join('')}</ul>`;
}

export async function renderWeighFeedback(pigId) {
  const box = $('#weigh-feedback');
  if (!box) return;
  const pig = await db.get('pigs', pigId);
  if (!pig) { box.innerHTML = ''; return; }
  const pts = await weightsFor(pigId);
  const alert = weightDropAlert(pts);
  const sum = weightSummary(pts);
  box.innerHTML = `<div class="card saved-card">
    <div class="saved-line"><span class="saved-check" aria-hidden="true">${icon('check')}</span>
      <div class="grow"><b>${esc(pig.name)} — ${sum.latest ? fmtGrams(sum.latest.grams) + ' g' : ''}</b>
        <span class="tiny muted">${esc(t('weigh.saved', { date: sum.latest ? fmtDate(sum.latest.at) : '' }))}</span></div>
      ${deltaChip(sum.delta)}
    </div>
    ${weightChart(pts)}
    ${alertBlock(alert, pig.name)}
  </div>`;
  /* Keep the field ready for the next pig. */
  const input = $('#grams');
  if (input) input.focus({ preventScroll: true });
}

export async function refreshWeigh() {
  const pigs = await getPigs();
  const box = $('.pig-choose');
  if (box) {
    const params = new URLSearchParams((location.hash.split('?')[1]) || '');
    const preselect = params.get('pig') || '';
    box.innerHTML = pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}" aria-label="${esc(t('weigh.save_aria', { name: p.name }))}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('');
  }
  await renderWeighToday();
}
