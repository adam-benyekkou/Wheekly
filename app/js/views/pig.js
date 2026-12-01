/* Wheekly — views/pig.js
   One pig, four quiet segments: Weight, Care, Photos, Vet. */
import { db, weightsFor, tasksForPig, careRows } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, blobURL, deltaChip, weightChart, alertBlock } from '../ui.js';
import {
  weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, fmtMoney, ageLabel, todayISO, daysBetween, taskTitle,
} from '../model.js';
import { t } from '../i18n/index.js';
import { careRowHTML } from './care.js';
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
  const entries = await db.byIndex('symptoms', 'pigId', pig.id);
  entries.sort((a, b) => String(b.startDate || b.date).localeCompare(String(a.startDate || a.date)));
  const cards = [];
  for (const s of entries) {
    const photos = (await db.byIndex('photos', 'symptomId', s.id)).sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)));
    const first = photos[0], last = photos[photos.length - 1];
    const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
    cards.push(`<a class="dossier-card ${s.status === 'resolved' ? 'resolved' : 'open'}" href="#/symptom/${esc(s.id)}">
      <span class="dossier-thumb">${first ? `<img src="${blobURL(first.blob)}" alt="">` : `<span class="empty-art">${icon('camera')}</span>`}</span>
      <span class="grow">
        <b>${esc(s.title)}</b>
        <span class="meta">${esc(t('confirm.photo_count', { n: photos.length }))}${days ? esc(t('pig.dossier_meta_days', { n: days })) : ''}</span>
        <span class="dossier-foot">
          <span class="pill ${s.status === 'resolved' ? 'soon' : 'due'}">${esc(t(s.status === 'resolved' ? 'care.pill.resolved' : 'care.pill.open'))}</span>
          <span class="tiny muted">${esc(t('pig.started', { date: fmtDate(s.startDate || s.date) }))}</span>
        </span>
      </span>
    </a>`);
  }
  return { entries, html: cards.join('') };
}

export async function viewPig(id) {
  const pig = await db.get('pigs', id);
  if (!pig) return missingPig();
  const tab = tabFromHash();
  const currency = getCurrency();
  const money = (n) => fmtMoney(n, currency);
  const [pts, rows, visits] = await Promise.all([
    weightsFor(id), tasksForPig(id), db.byIndex('visits', 'pigId', id),
  ]);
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
          <button class="icon-btn sm add-btn" type="button" data-action="open-task-form" aria-label="${esc(t('pig.new_task'))}">${icon('plus')}</button>
        </span>
      </div>
      ${fresh.length ? fresh.map((row) => careRowHTML(row)).join('') : `<div class="empty"><span class="empty-art">${icon('leaf')}</span>${esc(t('pig.no_care', { name: pig.name }))}</div>`}
      ${paused.length ? `<div class="care-group"><h2>${esc(t('care.paused'))}</h2>${paused.map((row) => careRowHTML(row)).join('')}</div>` : ''}
    </div>`;
  }

  if (tab === 'photos') {
    const { entries, html } = await dossierCards(pig);
    const open = entries.filter((e) => e.status !== 'resolved').length;
    body = `<div class="section mt-8">
      <div class="section-head"><h2>${esc(t('pig.dossiers'))}</h2>
        ${open ? `<span class="pill due">${esc(t('pig.open_count', { n: open }))}</span>` : (entries.length ? `<span class="pill soon">${esc(t('pig.all_resolved'))}</span>` : '')}
      </div>
      ${html || `<div class="empty"><span class="empty-art">${icon('camera')}</span>${esc(t('pig.no_dossiers'))}</div>`}
      <div class="btn-row"><button class="btn ghost block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} ${esc(t('pig.new_dossier'))}</button></div>
      ${entries.length ? `<p class="tiny muted center mt-10"><a class="link" href="#/pig/${esc(pig.id)}/photos">${esc(t('pig.full_timeline'))}</a></p>` : ''}
    </div>`;
  }

  if (tab === 'vet') {
    body = `<div class="section mt-8">
      <div class="section-head"><h2>${esc(t('pig.vet_costs'))}</h2><button class="link" data-action="open-visit-form" data-pig="${esc(pig.id)}">${esc(t('pig.add_visit'))}</button></div>
      ${visits.length ? `<div class="card">
        <ul class="log-list">${visits.map((v) => `<li class="visit-li">
          <button class="log-item log-item-btn visit-item" type="button" data-action="edit-visit" data-visit="${esc(v.id)}" aria-label="${esc(t('pig.edit_visit_aria', { reason: v.reason || t('pig.visit') }))}">
            <span class="when"><b>${esc(v.reason || t('pig.visit'))}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}</span></span>
            <span class="val">${money(v.cost)}</span>
            <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
          </button>
          ${v.invoice ? `<a class="invoice-thumb" href="${blobURL(v.invoice)}" target="_blank" rel="noopener"><img src="${blobURL(v.invoice)}" alt="${esc(t('pig.invoice'))}"><span>${esc(t('pig.invoice'))}</span></a>` : ''}
        </li>`).join('')}</ul>
        <div class="total-box"><span>${esc(t('pig.total_costs'))}</span><b>${money(total)}</b></div>
      </div>` : `<div class="empty"><span class="empty-art">${icon('receipt')}</span>${esc(t('pig.no_visits'))}</div>`}
      <div class="btn-row"><button class="btn ghost block" data-action="open-visit-form" data-pig="${esc(pig.id)}">${icon('receipt')} ${esc(t('pig.add_visit_btn'))}</button></div>
      <div class="btn-row"><button class="btn ghost block" data-action="export-pdf" data-pig="${esc(pig.id)}">${icon('pdf')} ${esc(t('pig.export_pdf'))}</button></div>
    </div>`;
  }

  return `${head}${segs}${body}
  <p class="notice">${esc(t('pig.notice'))}</p>`;
}
