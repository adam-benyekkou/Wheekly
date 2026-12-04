/* Wheekly — views/pig.js
   One pig, four quiet segments: Weight, Care, Photos, Vet. */
import { db, weightsFor, tasksForPig, careRows } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, blobURL, deltaChip, weightChart, alertBlock } from '../ui.js';
import {
  weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, fmtMoney, ageLabel, todayISO, daysBetween, taskTitle,
  vetAppointmentRows,
} from '../model.js';
import { t } from '../i18n/index.js';
import { concernCards, standaloneTreatments, treatmentLine } from './photos.js';
import { careRowHTML } from './care.js';
import { appointmentRowHTML } from './vet.js';
import { doseRowHTML } from './photos.js';
import { getCurrency } from '../prefs.js';
import { notWeighedPill } from '../empty-state.js';

const SEGMENTS = [
  ['weight', 'pig.seg.weight', 'scale'],
  ['care', 'pig.seg.care', 'heart'],
  ['photos', 'pig.seg.photos', 'camera'],
  ['vet', 'pig.seg.vet', 'receipt'],
];

export function missingPig() {
  return `<a class="link" href="#/pigs">${esc(t('common.back'))}</a>
  <div class="empty mt-16"><span class="empty-art">${icon('pig')}</span>${esc(t('pig.missing'))}<br><a class="link" href="#/pigs">${esc(t('pig.back_pigs'))}</a></div>`;
}

function tabFromHash() {
  const q = (location.hash.split('?')[1] || '');
  const tab = new URLSearchParams(q).get('tab');
  return SEGMENTS.some(([id]) => id === tab) ? tab : 'weight';
}

async function dossierCards(pig) {
  /* Replaced by concernCards() in photos.js: the tab lists health concerns
     with their active treatments. Kept out of the bundle path. */
  return concernCards(pig);
}
export async function viewPig(id) {
  const pig = await db.get('pigs', id);
  if (!pig) return missingPig();
  const tab = tabFromHash();
  const currency = getCurrency();
  const money = (n) => fmtMoney(n, currency);
  const [pts, rows, visits, symptomRows, appointmentRows] = await Promise.all([
    weightsFor(id), tasksForPig(id), db.byIndex('visits', 'pigId', id), db.byIndex('symptoms', 'pigId', id),
    db.byIndex('appointments', 'pigId', id),
  ]);
  const concernById = new Map(symptomRows.map((s) => [s.id, s]));
  const sum = weightSummary(pts);
  const alert = weightDropAlert(pts);
  const age = ageLabel(pig.birthdate);
  const due = rows.filter((row) => row.state === 'overdue' || row.state === 'today');
  const total = visits.reduce((acc, v) => acc + (Number(v.cost) || 0), 0);
  visits.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const freshPill = notWeighedPill(sum);

  const head = `<a class="link back-link" href="#/pigs">${esc(t('common.back'))}</a>
  <div class="pig-hero">
    ${pigAvatar(pig, 'xl')}
    <div class="pig-hero-main">
      <h1>${esc(pig.name)}</h1>
      <p class="meta">${esc(age || t('pig.age_unknown'))}${pig.birthdate ? ' · ' + esc(t('pig.born', { date: fmtDate(pig.birthdate) })) : ''}</p>
      ${freshPill ? `<p class="hero-tags">${freshPill}</p>` : ''}
    </div>
  </div>
  <div class="hero-actions">
    <a class="btn" href="#/weigh?pig=${esc(pig.id)}">${esc(t('pig.weigh'))}</a>
    <button class="btn ghost" type="button" data-action="edit-pig" data-pig="${esc(pig.id)}">${esc(t('pig.edit'))}</button>
  </div>
  ${pig.notes ? `<p class="pig-notes mt-16">${esc(pig.notes)}</p>` : ''}`;

  const segs = `<nav class="tabs" role="tablist" aria-label="${esc(t('app.nav_main'))}">
    ${SEGMENTS.map(([key, labelKey]) => `<a role="tab" href="#/pig/${esc(pig.id)}?tab=${key}"
      aria-selected="${tab === key}" ${tab === key ? 'aria-current="page"' : ''}>${esc(t(labelKey))}${key === 'care' && due.length ? ` <span class="group-count">${due.length}</span>` : ''}</a>`).join('')}
  </nav>`;

  let body = '';

  if (tab === 'weight') {
    const latest = sum.latest;
    body = `<section class="weight-section">
      <p class="cap">${esc(t('pig.latest'))}</p>
      ${latest
        ? `<div class="big-value">${fmtGrams(latest.grams)}<small>g</small></div>
           <div class="meta-line">${deltaChip(sum.delta)} <span class="tiny muted">${esc(t('pig.since', { date: fmtShort(latest.at) }))}</span></div>`
        : `<div class="big-value empty-value">${esc(t('pig.no_weigh'))}</div><p class="tiny muted">${esc(t('pig.first_number'))}</p>`}
      ${pts.length ? weightChart(pts, { interactive: true }) : weightChart([])}
      ${pts.length ? `<p class="tiny muted chart-hint">${esc(t('pig.tap_point'))}</p>` : ''}
      ${alertBlock(alert, pig.name)}
    </section>

    <div class="section">
      <div class="section-head"><h2>${esc(t('pig.history'))}</h2><span class="tiny muted">${esc(t('pig.entry_count', { n: pts.length }))}</span></div>
      ${pts.length ? `<div class="rows">
        ${[...pts].reverse().slice(0, 20).map((p) => `<button class="row" type="button" data-action="edit-weight" data-weight="${esc(p.id)}" aria-label="${esc(t('pig.edit_weight_aria', { date: fmtDate(p.at) }))}">
            <span class="grow"><b>${esc(fmtDate(p.at))}</b><span class="meta">${esc(t(p.at === todayISO() ? 'pig.today' : 'pig.weigh_in'))}</span></span>
            <span class="val">${fmtGrams(p.grams)} g</span>
            <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
          </button>`).join('')}
      </div>` : ''}
    </div>`;
  }

  if (tab === 'care') {
    const all = await careRows(true);
    const pigRows = all.filter((r) => r.pigId === id && !r.task.archivedAt);
    const paused = pigRows.filter((r) => r.state === 'paused');
    const fresh = pigRows.filter((r) => r.state !== 'paused');
    body = `<div class="section mt-8">
      <div class="section-head">
        <h2>${esc(t('pig.care_head', { name: pig.name }))}</h2>
        <span class="head-actions">
          <a class="link" href="#/care">${esc(t('home.all_care'))}</a>
          <button class="icon-btn sm add-btn" type="button" data-action="open-task-form" data-pig="${esc(pig.id)}" aria-label="${esc(t('pig.new_task'))}">${icon('plus')}</button>
        </span>
      </div>
      ${fresh.length ? fresh.map((row) => careRowHTML(row)).join('') : `<div class="empty"><span class="empty-art">${icon('leaf')}</span>${esc(t('pig.no_care', { name: pig.name }))}</div>`}
      ${paused.length ? `<div class="care-group"><h2>${esc(t('care.paused'))}</h2>${paused.map((row) => careRowHTML(row)).join('')}</div>` : ''}
    </div>`;
  }

  if (tab === 'photos') {
    const { entries, open, resolved, openHtml, resolvedHtml, treatments } = await concernCards(pig);
    const alone = standaloneTreatments(treatments);
    body = `<div class="section mt-8">
      <div class="section-head"><h2>${esc(t('pig.dossiers'))}</h2>
        ${open.length ? `<span class="pill due">${esc(t('pig.open_count', { n: open.length }))}</span>` : (entries.length ? `<span class="pill soon">${esc(t('pig.all_resolved'))}</span>` : '')}
      </div>
      ${openHtml}
      ${resolvedHtml ? `<div class="section-head mt-16"><h2>${esc(t('symptom.resolved_head'))}</h2></div>${resolvedHtml}` : ''}
      ${!entries.length ? `<div class="empty"><span class="empty-art">${icon('camera')}</span>${esc(t('pig.no_dossiers'))}</div>` : ''}
      ${alone.length ? `<div class="section-head mt-16"><h2>${esc(t('treatment.head'))}</h2></div>
        ${alone.map((x) => `<div class="card treat-card"><button class="treat-body" type="button" data-action="edit-treatment" data-treatment="${esc(x.id)}" aria-label="${esc(t('treatment.edit_aria', { name: x.name }))}">${treatmentLine(x)}</button>${doseRowHTML(x)}</div>`).join('')}` : ''}
      <div class="btn-row"><button class="btn block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('plus')} ${esc(t('pig.new_dossier'))}</button></div>
      ${entries.length ? `<p class="tiny muted center mt-10"><a class="link" href="#/pig/${esc(pig.id)}/photos">${esc(t('pig.full_timeline'))}</a></p>` : ''}
    </div>`;
  }

  if (tab === 'vet') {
    /* This Chon's own appointments come first: what is planned for them. */
    const upcoming = vetAppointmentRows(appointmentRows, todayISO());
    body = `<div class="section mt-8">
      <div class="section-head"><h2>${esc(t('appt.upcoming_head'))}</h2></div>
      ${upcoming.length ? `<ul class="vet-list vet-appt-list">${upcoming
        .map((a) => appointmentRowHTML(a, pig, a.concernId && concernById.has(a.concernId) ? concernById.get(a.concernId).title : ''))
        .join('')}</ul>` : `<p class="empty">${esc(t('appt.upcoming_empty'))}</p>`}
      <div class="btn-row"><button class="btn block" type="button" data-action="open-add-veto-sheet" data-pig="${esc(pig.id)}" aria-label="${esc(t('appt.add_aria'))}">${icon('plus')} ${esc(t('appt.add_menu_title'))}</button></div>
    </div>
    <div class="section mt-16">
      <div class="section-head"><h2>${esc(t('pig.vet_costs'))}</h2></div>
      ${visits.length ? `<div class="card">
        <ul class="log-list">${visits.map((v) => `<li class="visit-li">
          <button class="log-item log-item-btn visit-item" type="button" data-action="edit-visit" data-visit="${esc(v.id)}" aria-label="${esc(t('pig.edit_visit_aria', { reason: v.reason || t('pig.visit') }))}">
            <span class="when"><b>${esc(v.reason || t('pig.visit'))}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}${v.symptomId && concernById.has(v.symptomId) ? ' · ' + esc(concernById.get(v.symptomId).title) : ''}</span></span>
            <span class="val">${money(v.cost)}</span>
            <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
          </button>
          ${v.invoice ? `<a class="invoice-thumb" href="${blobURL(v.invoice)}" target="_blank" rel="noopener"><img src="${blobURL(v.invoice)}" alt="${esc(t('pig.invoice'))}"><span>${esc(t('pig.invoice'))}</span></a>` : ''}
        </li>`).join('')}</ul>
        <div class="total-box"><span>${esc(t('pig.total_costs'))}</span><b>${money(total)}</b></div>
      </div>` : `<div class="empty"><span class="empty-art">${icon('receipt')}</span>${esc(t('pig.no_visits'))}</div>`}
      <div class="btn-row"><button class="btn ghost block" data-action="export-pdf" data-pig="${esc(pig.id)}">${icon('pdf')} ${esc(t('pig.export_pdf'))}</button></div>
    </div>`;
  }

  return `${head}${segs}${body}`;
}
