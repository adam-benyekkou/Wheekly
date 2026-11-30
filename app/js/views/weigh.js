/* Wheekly — views/weigh.js */
import { db, getPigs, weightsFor } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, $, deltaChip, weightChart, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtDate, todayISO } from '../model.js';

export async function viewWeigh() {
  const pigs = await getPigs();
  if (!pigs.length) {
    return `${pageHead('Weigh-in', 'Who is on the scale?')}
      <div class="empty"><span class="empty-art">${icon('scale')}</span>Add a pig first, then the scale has somewhere to put the number.<br><br><button class="btn sm" data-action="open-pig-form">${icon('plus')} Add a pig</button></div>`;
  }
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const preselect = params.get('pig') || '';
  return `${pageHead('Weigh-in', 'Who is on the scale?', 'Put the pig on the scale first — then tap their face.')}
    <div class="weigh-card">
      <div class="grams-wrap">
        <input class="grams-input" id="grams" type="number" inputmode="numeric" min="50" max="3000" step="1" placeholder="0" aria-label="Weight in grams" autocomplete="off">
        <span class="unit">g</span>
      </div>
      <div class="choose-label">Who was it?</div>
      <div class="pig-choose">
        ${pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}">${pigAvatar(p)}<span>${esc(p.name)}</span></button>`).join('')}
      </div>
      <details class="details" style="margin-top:14px">
        <summary>Backdate this weigh-in</summary>
        <div class="field" style="margin:8px 0 0"><label for="weigh-date">Date</label><input id="weigh-date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
      </details>
    </div>
    <div id="weigh-feedback" style="margin-top:14px"></div>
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
  box.innerHTML = `<div class="card">
    <div class="card-row">
      ${pigAvatar(pig, 'sm')}
      <div class="grow"><strong>${esc(pig.name)}</strong>
        <div class="tiny muted">${sum.latest ? fmtGrams(sum.latest.grams) + ' g · ' + esc(fmtDate(sum.latest.at)) : ''}</div></div>
      ${deltaChip(sum.delta)}
    </div>
    ${weightChart(pts)}
    ${alertBlock(alert, pig.name)}
  </div>`;
}

export async function refreshWeigh() {
  const pigs = await getPigs();
  const box = $('.pig-choose');
  if (box) {
    const params = new URLSearchParams((location.hash.split('?')[1]) || '');
    const preselect = params.get('pig') || '';
    box.innerHTML = pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" class="${p.id === preselect ? 'preselected' : ''}">${pigAvatar(p)}<span>${esc(p.name)}</span></button>`).join('');
  }
  await renderWeighToday();
}
