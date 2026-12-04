/* Wheekly — views/photos.js
   Health concerns (the old symptom dossiers): one concern per thing you
   noticed, its dated photos, its notes and its treatments. Day 0 is the first
   check-in, never "now". Wheekly keeps a record: no dose, no advice, no
   judgement about how long a concern lasts. */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon, blobURL, pageHead } from '../ui.js';
import {
  fmtDate, fmtShort, fmtMoney, daysBetween, todayISO, concernTiming, treatmentSummary, treatmentTiming,
  treatmentStatus, treatmentEnd, activeTreatments, treatmentFrequency, taskEvery, everyLabel, taskTitle,
  doseProgress, doseActive,
} from '../model.js';
import { t } from '../i18n/index.js';
import { getCurrency } from '../prefs.js';
import { missingPig } from './pig.js';

async function checkinsFor(symptomId) {
  return (await db.byIndex('photos', 'symptomId', symptomId))
    .sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

/** Concerns of one Chon, open first, newest first inside each group. */
export async function concernsFor(pigId) {
  const entries = await db.byIndex('symptoms', 'pigId', pigId);
  entries.sort((a, b) => {
    const openA = a.status === 'resolved' ? 1 : 0;
    const openB = b.status === 'resolved' ? 1 : 0;
    return (openA - openB) || String(b.startDate || b.date).localeCompare(String(a.startDate || a.date));
  });
  return entries;
}

export async function treatmentsForPig(pigId) {
  return (await db.byIndex('treatments', 'pigId', pigId))
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export async function treatmentsForSymptom(symptomId) {
  const list = await db.byIndex('treatments', 'symptomId', symptomId);
  return list.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

function statusPill(status, lang = undefined) {
  return `<span class="pill ${status === 'resolved' ? 'soon' : 'due'}">${esc(t(status === 'resolved' ? 'care.pill.resolved' : 'care.pill.open', {}, lang))}</span>`;
}

/** One timeline line for a treatment: name, dose/frequency, then its dates. */
export function treatmentLine(treatment, today = todayISO()) {
  const timing = treatmentTiming(treatment, today);
  const end = treatmentEnd(treatment);
  const active = treatmentStatus(treatment, today) === 'active';
  let time = '';
  if (active && timing.day && timing.total) {
    time = t('treatment.day_line', { since: timing.since, day: timing.day, total: timing.total });
    if (timing.remainingLabel) time += ` · ${timing.remainingLabel}`;
  } else if (active) {
    time = t('treatment.since_line', { since: timing.since || '' });
  } else if (timing.span) {
    time = timing.span;
  }
  const detail = [treatment.dose, treatmentFrequency(treatment)].filter(Boolean).join(' · ');
  return `<b class="treat-name">${esc(treatment.name)}</b>
    ${detail ? `<span class="treat-detail">${esc(detail)}</span>` : ''}
    ${time ? `<span class="treat-time">${esc(time)}</span>` : ''}
    ${treatment.notes ? `<span class="treat-note">${esc(treatment.notes)}</span>` : ''}
    ${treatment.remind && active && end ? `<span class="treat-time">${esc(t('treatment.reminder_on'))}</span>` : ''}`;
}

async function concernCard(pig, entry, treatments) {
  const photos = await checkinsFor(entry.id);
  const first = photos[0], last = photos[photos.length - 1];
  const timing = concernTiming(entry);
  const mine = treatments.filter((x) => x.symptomId === entry.id);
  const active = activeTreatments(mine);
  return `<a class="dossier-card ${entry.status === 'resolved' ? 'resolved' : 'open'}" href="#/symptom/${esc(entry.id)}">
      <span class="dossier-thumb">${first ? `<img src="${blobURL(first.blob)}" alt="">` : `<span class="empty-art">${icon('camera')}</span>`}</span>
      <span class="grow">
        <b>${esc(entry.title)}</b>
        <span class="meta">${esc(timing ? timing.label : '')}${photos.length ? ' · ' + esc(t('confirm.photo_count', { n: photos.length })) : ''}</span>
        ${active.map((x) => `<span class="meta treat-line">${esc(treatmentSummary(x))}</span>`).join('')}
        <span class="dossier-foot">
          ${statusPill(entry.status)}
          <span class="tiny muted">${esc(entry.status === 'resolved'
            ? t('symptom.resolved_on', { date: fmtShort(String(entry.resolvedAt || entry.startDate).slice(0, 10)) })
            : t('pig.started', { date: fmtDate(entry.startDate || entry.date) }))}</span>
        </span>
      </span>
    </a>`;
}

/** The whole "Soucis" list of one Chon, open first, then resolved. */
export async function concernCards(pig) {
  const entries = await concernsFor(pig.id);
  const treatments = await treatmentsForPig(pig.id);
  const open = entries.filter((e) => e.status !== 'resolved');
  const resolved = entries.filter((e) => e.status === 'resolved');
  const openCards = [];
  for (const entry of open) openCards.push(await concernCard(pig, entry, treatments));
  const resolvedCards = [];
  for (const entry of resolved) resolvedCards.push(await concernCard(pig, entry, treatments));
  return { entries, treatments, open, resolved, openHtml: openCards.join(''), resolvedHtml: resolvedCards.join('') };
}

/** Standalone treatments (vitamin C, a one-off course): no concern of their own. */
export function standaloneTreatments(treatments = [], today = todayISO()) {
  return treatments.filter((x) => !x.symptomId);
}

export async function viewPigPhotos(pigId) {
  const pig = await db.get('pigs', pigId);
  if (!pig) return missingPig();
  const { entries, open, resolved, openHtml, resolvedHtml, treatments } = await concernCards(pig);
  const alone = standaloneTreatments(treatments);
  return `<a class="link" href="#/pig/${esc(pig.id)}">← ${esc(pig.name)}</a>
    ${pageHead(t('symptom.photos_of', { name: pig.name }), t('symptom.photos_sub'))}
    <div class="row-meta">
      <span class="tiny muted">${esc(t('symptom.dossier_count', { n: entries.length }))}</span>
      ${open.length ? `<span class="pill due">${esc(t('pig.open_count', { n: open.length }))}</span>` : (entries.length ? statusPill('resolved') : '')}
    </div>
    ${openHtml ? `<div class="section"><div class="section-head"><h2>${esc(t('symptom.open_head'))}</h2></div>${openHtml}</div>` : ''}
    ${resolvedHtml ? `<div class="section"><div class="section-head"><h2>${esc(t('symptom.resolved_head'))}</h2></div>${resolvedHtml}</div>` : ''}
    ${!entries.length ? `<div class="empty"><span class="empty-art">${icon('camera')}</span>${esc(t('symptom.no_dossiers'))}</div>` : ''}
    ${alone.length ? `<div class="section"><div class="section-head"><h2>${esc(t('treatment.head'))}</h2></div>
      ${alone.map((x) => `<div class="card treat-card"><div class="treat-body">${treatmentLine(x)}</div>
        ${treatmentStatus(x) === 'active' ? doseRowHTML(x) : ''}
        <button class="btn ghost sm" type="button" data-action="edit-treatment" data-treatment="${esc(x.id)}">${icon('edit')} ${esc(t('treatment.edit_aria', { name: x.name }))}</button>
        ${treatmentStatus(x) === 'active' && treatmentEnd(x) ? `<button class="btn ghost sm" type="button" data-action="calendar-treatment" data-treatment="${esc(x.id)}">${icon('calendar')} ${esc(t('calendar.add'))}</button>` : ''}</div>`).join('')}
    </div>` : ''}
    <div class="btn-row"><button class="btn block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('plus')} ${esc(t('pig.new_dossier'))}</button></div>`;
}

/**
 * "Antibiotique · 1 sur 2": one tap logs a dose, the second gesture undoes the
 * last one. No hour is ever imposed and a missed dose is never signalled.
 */
export function doseRowHTML(treatment, today = todayISO()) {
  const progress = doseActive(treatment, today) ? doseProgress(treatment, today) : null;
  if (!progress) return '';
  return `<div class="dose-row">
    <span class="dose-count">${esc(treatment.name)} · ${esc(progress.label)}</span>
    <div class="dose-actions">
      <button class="btn sm" type="button" data-action="dose-add" data-treatment="${esc(treatment.id)}" aria-label="${esc(t('dose.aria_add', { name: treatment.name }))}">${icon('pill')} ${esc(t('dose.add'))}</button>
      ${progress.done ? `<button class="btn ghost sm" type="button" data-action="dose-undo" data-treatment="${esc(treatment.id)}" aria-label="${esc(t('dose.aria_undo', { name: treatment.name }))}">${esc(t('dose.undo'))}</button>` : ''}
    </div>
  </div>`;
}

/** One treatment row on the concern screen, with its own quiet actions. */
function treatmentRow(treatment, today) {
  const active = treatmentStatus(treatment, today) === 'active';
  const canExport = active && !!treatmentEnd(treatment);
  return `<div class="treat-card${active ? '' : ' done'}">
    <button class="treat-body" type="button" data-action="edit-treatment" data-treatment="${esc(treatment.id)}" aria-label="${esc(t('treatment.edit_aria', { name: treatment.name }))}">
      ${treatmentLine(treatment, today)}
    </button>
    ${active ? doseRowHTML(treatment, today) : ''}
    <div class="treat-actions">
      <span class="pill ${active ? 'due' : 'soon'}">${esc(t(active ? 'treatment.status.active' : 'treatment.status.done'))}</span>
      ${canExport ? `<button class="btn ghost sm" type="button" data-action="calendar-treatment" data-treatment="${esc(treatment.id)}">${icon('calendar')} ${esc(t('calendar.add'))}</button>` : ''}
      <button class="btn ghost sm" type="button" data-action="toggle-treatment" data-treatment="${esc(treatment.id)}">${esc(t(active ? 'treatment.finish' : 'treatment.reopen'))}</button>
    </div>
  </div>`;
}

export async function viewSymptom(id) {
  const entry = await db.get('symptoms', id);
  if (!entry) return `<a class="link" href="#/pigs">${esc(t('common.back'))}</a><div class="empty mt-16">${esc(t('symptom.gone'))}</div>`;
  const pig = await db.get('pigs', entry.pigId);
  const photos = await checkinsFor(id);
  const first = photos[0], last = photos[photos.length - 1];
  const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
  const resolved = entry.status === 'resolved';
  const today = todayISO();
  const treatments = await treatmentsForSymptom(id);
  const active = treatments.filter((x) => treatmentStatus(x, today) === 'active');
  const finished = treatments.filter((x) => treatmentStatus(x, today) !== 'active');
  const timing = concernTiming(entry, today);
  const visits = (await db.all('visits'))
    .filter((v) => v.symptomId === id)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const linkedCare = (await db.all('tasks'))
    .filter((x) => x.concernId === id)
    .sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const money = (n) => fmtMoney(n, getCurrency());

  const compare = photos.length >= 1 ? `<div class="card">
      <div class="section-head mb-0"><h2>${esc(t('symptom.day0_vs_latest'))}</h2>
        <span class="tiny muted">${photos.length > 1 ? esc(t('symptom.apart', { n: days })) : esc(t('symptom.first_checkin'))}</span></div>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="${esc(t('symptom.day0_alt'))}"></div><figcaption><b>${esc(t('symptom.day0'))}</b>${esc(fmtDate(first.takenAt))}${first.note ? `<br><span class="tiny muted">${esc(first.note)}</span>` : ''}</figcaption></figure>
        ${last && last !== first ? `<figure><div class="ph"><img src="${blobURL(last.blob)}" alt="${esc(t('symptom.latest_alt'))}"></div><figcaption><b>${esc(t('symptom.latest_day', { n: days }))}</b>${esc(fmtDate(last.takenAt))}${last.note ? `<br><span class="tiny muted">${esc(last.note)}</span>` : ''}</figcaption></figure>` : ''}
      </div>
      <p class="tiny muted m-0">${esc(t('symptom.compare_hint'))}</p>
    </div>` : '';

  return `<a class="link" href="#/pig/${esc(entry.pigId)}?tab=photos">${esc(t('symptom.back_timeline', { name: pig ? pig.name : t('pig.back_pigs') }))}</a>
    ${pageHead(entry.title, `${pig ? pig.name + ' · ' : ''}${t(resolved ? 'care.pill.resolved' : 'care.pill.open')}${timing && timing.label ? ' · ' + timing.label : ''}`)}
    <div class="btn-row mb-8">
      <button class="btn sm" data-action="add-checkin" data-symptom="${esc(entry.id)}">${icon('camera')} ${esc(t('symptom.add_checkin'))}</button>
      <button class="btn ghost sm" data-action="edit-symptom" data-symptom="${esc(entry.id)}">${icon('edit')} ${esc(t('pig.edit'))}</button>
      <button class="btn ghost sm" data-action="toggle-symptom" data-symptom="${esc(entry.id)}">${esc(t(resolved ? 'symptom.reopen' : 'symptom.resolve'))}</button>
    </div>
    ${compare}
    ${entry.notes ? `<p class="pig-notes mt-16">${esc(entry.notes)}</p>` : ''}

    <div class="section">
      <div class="section-head"><h2>${esc(t('treatment.head'))}</h2>
        ${active.length ? `<span class="pill due">${esc(t('pig.open_count', { n: active.length }))}</span>` : ''}</div>
      ${active.length ? `<div class="treat-list">${active.map((x) => treatmentRow(x, today)).join('')}</div>` : `<p class="tiny muted">${esc(t('treatment.none'))}</p>`}
      ${finished.length ? `<div class="section-head mt-16"><h2>${esc(t('treatment.finished_head'))}</h2></div>
        <div class="treat-list">${finished.map((x) => treatmentRow(x, today)).join('')}</div>` : ''}
      <div class="btn-row"><button class="btn block" type="button" data-action="open-treatment-form" data-pig="${esc(entry.pigId)}" data-symptom="${esc(entry.id)}">${icon('pill')} ${esc(t('treatment.add'))}</button></div>
    </div>

    <div class="section">
      <div class="section-head"><h2>${esc(t('symptom.care_head'))}</h2></div>
      ${linkedCare.length ? `<div class="treat-list">${linkedCare.map((x) => `<div class="treat-card${x.archivedAt ? ' done' : ''}">
        <button class="treat-body" type="button" data-action="edit-task" data-task="${esc(x.id)}" aria-label="${esc(t('care.open_aria', { name: taskTitle(x) }))}">
          <b class="treat-name">${esc(taskTitle(x))}</b>
          <span class="treat-time">${esc(everyLabel(taskEvery(x)))}</span>
          ${x.archivedAt ? `<span class="pill">${esc(t('care.pill.archived'))}</span>` : (x.paused ? `<span class="pill">${esc(t('care.pill.paused'))}</span>` : '')}
        </button>
      </div>`).join('')}</div>` : `<p class="tiny muted">${esc(t('symptom.no_care'))}</p>`}
    </div>

    <div class="sub-actions">
      <button class="sub-action" type="button" data-action="open-task-form" data-pig="${esc(entry.pigId)}" data-concern="${esc(entry.id)}">${icon('plus')} ${esc(t('symptom.actions.add_care'))}</button>
      <button class="sub-action" type="button" data-action="open-visit-form" data-pig="${esc(entry.pigId)}" data-concern="${esc(entry.id)}">${icon('plus')} ${esc(t('symptom.actions.add_visit'))}</button>
    </div>

    <div class="section">
      <div class="section-head"><h2>${esc(t('symptom.visits_head'))}</h2>${visits.length ? `<span class="tiny muted">${esc(t('symptom.visit_count', { n: visits.length }))}</span>` : ''}</div>
      ${visits.length ? `<div class="card"><ul class="log-list">${visits.map((v) => `<li class="visit-li">
        <button class="log-item log-item-btn visit-item" type="button" data-action="edit-visit" data-visit="${esc(v.id)}" aria-label="${esc(t('pig.edit_visit_aria', { reason: v.reason || t('pig.visit') }))}">
          <span class="when"><b>${esc(v.reason || t('pig.visit'))}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}</span></span>
          <span class="val">${money(v.cost)}</span>
          <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
        </button>
      </li>`).join('')}</ul></div>` : `<p class="tiny muted">${esc(t('symptom.no_visits'))}</p>`}
    </div>

    <div class="section">
      <div class="section-head"><h2>${esc(t('symptom.checkins'))}</h2><span class="tiny muted">${esc(t('symptom.oldest_first'))}</span></div>
      ${photos.length ? `<div class="card"><div class="checkin-list">${photos.map((p) => `
        <div class="checkin">
          <span class="thumb"><img src="${blobURL(p.blob)}" alt=""></span>
          <span class="grow"><b>${esc(fmtDate(p.takenAt))}</b>
            <span class="tiny muted">${esc(t('symptom.day_n', { n: daysBetween(first.takenAt, p.takenAt) }))}</span>
            ${p.note ? `<span class="tiny block mt-2">${esc(p.note)}</span>` : ''}</span>
          <button class="icon-btn sm" type="button" data-action="delete-checkin" data-photo="${esc(p.id)}" data-symptom="${esc(entry.id)}" aria-label="${esc(t('symptom.delete_checkin_aria', { date: fmtDate(p.takenAt) }))}">${icon('trash')}</button>
        </div>`).join('')}</div></div>` : `<div class="empty">${esc(t('symptom.no_photos'))}</div>`}
    </div>
    <button class="btn danger block sm" data-action="delete-symptom" data-symptom="${esc(entry.id)}">${esc(t('symptom.delete_dossier'))}</button>`;
}
