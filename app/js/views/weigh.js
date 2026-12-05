/* Wheekly — views/weigh.js
   One hand, one number: pick the pig (a tap only selects), type the grams,
   then press the one button in the thumb zone. Nothing is saved by accident. */
import { db, getPigs, weightsFor, weightsByPig } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, $, deltaChip, weightChart, alertBlock } from '../ui.js';
import { weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, todayISO } from '../model.js';
import { t, localeTag } from '../i18n/index.js';

/** Who is selected right now — read from the DOM, never a parallel state. */
export function selectedWeighPig() {
  const btn = document.querySelector('[data-weigh-pig][aria-pressed="true"]');
  return btn ? btn.dataset.weighPig : '';
}

function selectedLine(pig, sum) {
  if (!pig) return esc(t('weigh.selected_none'));
  if (!sum.latest) return esc(t('weigh.selected_no_weight', { name: pig.name }));
  return esc(t('weigh.selected', {
    name: pig.name, grams: fmtGrams(sum.latest.grams), date: fmtShort(sum.latest.at),
  }));
}

function lastLine(pig, sum) {
  const date = $('#weigh-last-date');
  const grams = $('#weigh-last-grams');
  if (date) date.textContent = sum.latest ? fmtShort(sum.latest.at) : '—';
  if (grams) grams.textContent = sum.latest ? `${fmtGrams(sum.latest.grams)} g` : '';
  const label = $('#weigh-save');
  if (label) label.textContent = pig ? t('weigh.save_for', { name: pig.name }) : t('common.save');
}

/** A tap on a pig only selects it; the save button is the one write. */
export function selectWeighPig(pigId, pigs, sums) {
  document.querySelectorAll('[data-weigh-pig]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.weighPig === pigId));
  });
  const pig = pigs.find((p) => p.id === pigId);
  const saveBtn = $('#weigh-save');
  if (saveBtn) { saveBtn.dataset.pig = pigId; saveBtn.textContent = pig ? t('weigh.save_for', { name: pig.name }) : t('common.save'); }
  const line = $('#weigh-selected');
  if (line) line.innerHTML = selectedLine(pig, (sums && sums[pigId]) || { latest: null });
  lastLine(pig, (sums && sums[pigId]) || { latest: null });
  const input = $('#grams');
  if (input) input.focus({ preventScroll: true });
}

export async function viewWeigh() {
  const pigs = await getPigs();
  if (!pigs.length) {
    return `<h1>${esc(t('weigh.title'))}</h1>
      <p class="next-meta">${esc(t('weigh.sub_empty'))}</p>
      <div class="empty mt-16"><span class="empty-art">${icon('scale')}</span>${esc(t('weigh.sub_empty'))}<br><br><button class="btn sm" data-action="open-pig-form">${icon('plus')} ${esc(t('weigh.add_pig'))}</button></div>`;
  }
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const wanted = params.get('pig') || '';
  const sums = {};
  const byPig = await weightsByPig();
  for (const p of pigs) sums[p.id] = weightSummary(byPig.get(p.id) || []);
  const selected = pigs.find((p) => p.id === wanted) || pigs[0];
  /* Came from a Chon's page (?pig=): the screen is already for that Chon,
     so the picker is not asked again. Without a pig, the usual row shows. */
  const locked = !!wanted && pigs.some((p) => p.id === wanted);

  return `<div class="page-head"><div>
      <h1>${esc(t('weigh.title'))}</h1>
      <p id="weigh-selected">${selectedLine(selected, sums[selected.id] || { latest: null })}</p>
    </div></div>

    ${locked
      ? `<div class="pig-locked" role="group" aria-label="${esc(t('weigh.pick'))}">${pigAvatar(selected, 'sm', { cls: 'pig-check-avatar' })}<span class="pig-check-name">${esc(selected.name)}</span></div>`
      : `<div class="pig-choose" role="group" aria-label="${esc(t('weigh.pick'))}">
      ${pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" aria-pressed="${p.id === selected.id}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('')}
    </div>`}

    <div class="weigh-card">
      <div class="weigh-label"><label for="grams">${esc(t('weigh.grams'))}</label><span class="edit">${esc(t('weigh.tap_edit'))}</span></div>
      <div class="grams-wrap">
        <input class="grams-input" id="grams" type="number" inputmode="numeric" pattern="[0-9]*" min="50" max="3000" step="1" placeholder="0" enterkeyhint="done" autocomplete="off" aria-label="${esc(t('weigh.grams_label'))}">
        <span class="unit" aria-hidden="true">g</span>
      </div>
      <div class="weigh-prev"><span id="weigh-last-date">${sums[selected.id] && sums[selected.id].latest ? esc(fmtShort(sums[selected.id].latest.at)) : '—'}</span><b id="weigh-last-grams">${sums[selected.id] && sums[selected.id].latest ? `${fmtGrams(sums[selected.id].latest.grams)} g` : ''}</b></div>
      <details class="details weigh-more">
        <summary>${esc(t('weigh.backdate'))}</summary>
        <div class="field mt-8"><label for="weigh-date">${esc(t('common.date'))}</label><input id="weigh-date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
      </details>
    </div>

    <div class="dock"><button class="btn block" id="weigh-save" type="button" data-action="save-weight" data-pig="${esc(selected.id)}">${esc(t('weigh.save_for', { name: selected.name }))}</button></div>

    <div id="weigh-feedback" class="weigh-feedback" role="status" aria-live="polite"></div>
    <div class="section">
      <div class="section-head"><h2>${esc(t('weigh.today_entries'))}</h2></div>
      <div id="weigh-today"><span class="tiny muted">${esc(t('weigh.nothing_today'))}</span></div>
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
    /* A record imported without a readable createdAt must not print
       "Invalid Date"; the time line is simply left out. */
    const stamp = new Date(w.createdAt);
    const clock = w.createdAt && !Number.isNaN(stamp.getTime())
      ? stamp.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' })
      : '';
    return `<li class="log-item">${pigAvatar(p || { name: '?' }, 'sm')}<span class="when"><b>${esc(p ? p.name : t('weigh.unknown_pig'))}</b>${clock ? `<span>${esc(clock)}</span>` : ''}</span><span class="val">${fmtGrams(w.grams)} g</span></li>`;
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
      ${pigAvatar(pig, 'xs')}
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

/** Tap handler: load the numbers for the picker, then select (never save). */
export async function choosePig(pigId) {
  const pigs = await getPigs();
  const sums = {};
  const byPig = await weightsByPig();
  for (const p of pigs) sums[p.id] = weightSummary(byPig.get(p.id) || []);
  selectWeighPig(pigId, pigs, sums);
}

/** Refresh the header line and the picker after a save or a pig edit. */
export async function refreshWeigh() {
  const pigs = await getPigs();
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const wanted = params.get('pig') || '';
  const sums = {};
  const byPig = await weightsByPig();
  for (const p of pigs) sums[p.id] = weightSummary(byPig.get(p.id) || []);
  const current = selectedWeighPig() || wanted || (pigs[0] && pigs[0].id);
  const box = $('.pig-choose');
  if (box) {
    box.innerHTML = pigs.map((p) => `<button type="button" data-weigh-pig="${esc(p.id)}" aria-pressed="${p.id === current}">${pigAvatar(p, 'md')}<span>${esc(p.name)}</span></button>`).join('');
  }
  const pig = pigs.find((p) => p.id === current);
  const line = $('#weigh-selected');
  if (line) line.innerHTML = selectedLine(pig, (sums[current]) || { latest: null });
  lastLine(pig, sums[current] || { latest: null });
  const saveBtn = $('#weigh-save');
  if (saveBtn) saveBtn.dataset.pig = current || '';
  await renderWeighToday();
}
