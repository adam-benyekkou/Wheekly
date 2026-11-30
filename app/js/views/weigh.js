/* Wheekly — views/weigh.js
   Herd flow: type the number, tap who it was. The field is focused and the
   pigs are big targets, because this is done with one hand and a wriggling pig. */
import { db, getPigs, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, $, deltaChip, weightChart, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtDate, todayISO, everyLabel } from '../model.js';

export async function viewWeigh() {
  const pigs = await getPigs();
  if (!pigs.length) {
    return `${pageHead('Weigh-in', 'Add a pig first, then the scale has somewhere to put the number.')}
      <div class="empty"><span class="empty-art">${icon('scale')}</span>Add a pig first, then the scale has somewhere to put the number.<br><br><button class="btn sm" data-action="open-pig-form">${icon('plus')} Add a pig</button></div>`;
  }
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const preselect = params.get('pig') || '';
  return `${pageHead('Who is on the scale?', 'Put the pig on the scale first — then tap their face.')}
    <div class="weigh-card">
      <label class="sr-only" for="grams">Weight in grams</label>
      <div class="grams-wrap">
        <input class="grams-input" id="grams" type="number" inputmode="numeric" pattern="[0-9]*" min="50" max="3000" step="1" placeholder="0" enterkeyhint="done" autocomplete="off">
        <span class="unit" aria-hidden="true">g</span>
      </div>
      <div class="choose-label">Who was it?</div>
      <div class="pig-choose">
        ${pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}" aria-label="Save this weight for ${esc(p.name)}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('')}
      </div>
      <details class="details weigh-more">
        <summary>Backdate this weigh-in</summary>
        <div class="field mt-8"><label for="weigh-date">Date</label><input id="weigh-date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
      </details>
    </div>
    <div id="weigh-feedback" class="weigh-feedback" role="status" aria-live="polite"></div>
    <p class="notice">Grams only — it's the scale's own unit, and it makes small changes visible. Tap each pig in turn if you're weighing the whole herd.</p>
    <div class="section">
      <div class="section-head"><h2>Today's entries</h2></div>
      <div class="card" id="weigh-today"><span class="tiny muted">Nothing yet today.</span></div>
    </div>`;
}

export async function renderWeighToday() {
  const box = $('#weigh-today');
  if (!box) return;
  const pigs = await getPigs();
  const byId = new Map(pigs.map((p) => [p.id, p]));
  const all = await db.all('weights');
  const todays = all.filter((w) => w.at === todayISO()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!todays.length) { box.innerHTML = '<span class="tiny muted">Nothing yet today.</span>'; return; }
  box.innerHTML = `<ul class="log-list">${todays.map((w) => {
    const p = byId.get(w.pigId);
    return `<li class="log-item">${pigAvatar(p || { name: '?' }, 'sm')}<span class="when"><b>${esc(p ? p.name : 'Unknown pig')}</b><span>${esc(new Date(w.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</span></span><span class="val">${fmtGrams(w.grams)} g</span></li>`;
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
        <span class="tiny muted">saved · ${sum.latest ? esc(fmtDate(sum.latest.at)) : ''} · next pig when you're ready</span></div>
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
    box.innerHTML = pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}" aria-label="Save this weight for ${esc(p.name)}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('');
  }
  await renderWeighToday();
}
