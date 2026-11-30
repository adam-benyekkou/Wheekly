/* Wheekly — views/photos.js
   Symptom dossiers: one dossier per thing you noticed, with dated photo
   check-ins added over time. Day 0 is the first check-in, never "now". */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon, blobURL, pageHead } from '../ui.js';
import { fmtDate, fmtShort, daysBetween } from '../model.js';
import { t } from '../i18n/index.js';
import { missingPig } from './pig.js';

async function checkinsFor(symptomId) {
  return (await db.byIndex('photos', 'symptomId', symptomId))
    .sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export async function viewPigPhotos(pigId) {
  const pig = await db.get('pigs', pigId);
  if (!pig) return missingPig();
  const entries = await db.byIndex('symptoms', 'pigId', pigId);
  entries.sort((a, b) => String(b.startDate || b.date).localeCompare(String(a.startDate || a.date)));
  const cards = [];
  let openCount = 0;
  for (const e of entries) {
    const photos = await checkinsFor(e.id);
    if (e.status !== 'resolved') openCount++;
    const first = photos[0], last = photos[photos.length - 1];
    const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
    cards.push(`<a class="timeline-entry" href="#/symptom/${esc(e.id)}">
      <div class="te-head"><h3>${esc(e.title)}</h3>
        <span class="pill ${e.status === 'resolved' ? 'soon' : 'due'}">${esc(t(e.status === 'resolved' ? 'care.pill.resolved' : 'care.pill.open'))}</span></div>
      <div class="thumb-grid">
        ${first ? `<span class="thumb"><img src="${blobURL(first.blob)}" alt=""><span class="thumb-date">${esc(t('symptom.day0'))} · ${esc(fmtShort(first.takenAt))}</span></span>` : ''}
        ${last && last !== first ? `<span class="thumb"><img src="${blobURL(last.blob)}" alt=""><span class="thumb-date">${esc(t('symptom.latest'))} · ${esc(fmtShort(last.takenAt))}</span></span>` : ''}
        ${photos.length > 2 ? `<span class="thumb thumb-more">+${photos.length - 2}</span>` : ''}
      </div>
      <p class="tiny muted mt-8">${esc(t('confirm.photo_count', { n: photos.length }))}${days ? esc(t('pig.dossier_meta_days', { n: days })) : ''} · ${esc(t('pig.started', { date: fmtDate(e.startDate || e.date) }))}</p>
    </a>`);
  }
  return `<a class="link" href="#/pig/${esc(pig.id)}">← ${esc(pig.name)}</a>
    ${pageHead(t('symptom.photos_of', { name: pig.name }), t('symptom.photos_sub'))}
    <div class="btn-row mb-16"><button class="btn block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} ${esc(t('pig.new_dossier'))}</button></div>
    <div class="row-meta row-meta">
      <span class="tiny muted">${esc(t('symptom.dossier_count', { n: entries.length }))}</span>
      ${openCount ? `<span class="pill due">${esc(t('pig.open_count', { n: openCount }))}</span>` : (entries.length ? `<span class="pill soon">${esc(t('pig.all_resolved'))}</span>` : '')}
    </div>
    ${cards.length ? cards.join('') : `<div class="empty"><span class="empty-art">${icon('camera')}</span>${esc(t('symptom.no_dossiers'))}</div>`}`;
}

export async function viewSymptom(id) {
  const entry = await db.get('symptoms', id);
  if (!entry) return `<a class="link" href="#/pigs">${esc(t('common.back'))}</a><div class="empty mt-16">${esc(t('symptom.gone'))}</div>`;
  const pig = await db.get('pigs', entry.pigId);
  const photos = await checkinsFor(id);
  const first = photos[0], last = photos[photos.length - 1];
  const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
  const resolved = entry.status === 'resolved';

  const compare = photos.length >= 1 ? `<div class="card">
      <div class="section-head mb-0"><h2>${esc(t('symptom.day0_vs_latest'))}</h2>
        <span class="tiny muted">${photos.length > 1 ? esc(t('symptom.apart', { n: days })) : esc(t('symptom.first_checkin'))}</span></div>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="${esc(t('symptom.day0_alt'))}"></div><figcaption><b>${esc(t('symptom.day0'))}</b>${esc(fmtDate(first.takenAt))}${first.note ? `<br><span class="tiny muted">${esc(first.note)}</span>` : ''}</figcaption></figure>
        ${last && last !== first ? `<figure><div class="ph"><img src="${blobURL(last.blob)}" alt="${esc(t('symptom.latest_alt'))}"></div><figcaption><b>${esc(t('symptom.latest_day', { n: days }))}</b>${esc(fmtDate(last.takenAt))}${last.note ? `<br><span class="tiny muted">${esc(last.note)}</span>` : ''}</figcaption></figure>` : ''}
      </div>
      <p class="tiny muted m-0">${esc(t('symptom.compare_hint'))}</p>
    </div>` : '';

  return `<a class="link" href="#/pig/${esc(entry.pigId)}/photos">${esc(t('symptom.back_timeline', { name: pig ? pig.name : t('pig.back_pigs') }))}</a>
    ${pageHead(entry.title, `${pig ? pig.name + ' · ' : ''}${t(resolved ? 'care.pill.resolved' : 'care.pill.open')} · ${t('pig.started', { date: fmtDate(entry.startDate || entry.date) })}`)}
    <div class="btn-row mb-8">
      <button class="btn sm" data-action="add-checkin" data-symptom="${esc(entry.id)}">${icon('camera')} ${esc(t('symptom.add_checkin'))}</button>
      <button class="btn ghost sm" data-action="edit-symptom" data-symptom="${esc(entry.id)}">${icon('edit')} ${esc(t('pig.edit'))}</button>
      <button class="btn ghost sm" data-action="toggle-symptom" data-symptom="${esc(entry.id)}">${esc(t(resolved ? 'symptom.reopen' : 'symptom.resolve'))}</button>
    </div>
    ${compare}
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
    <button class="btn danger block sm" data-action="delete-symptom" data-symptom="${esc(entry.id)}">${esc(t('symptom.delete_dossier'))}</button>
    <p class="notice">${esc(t('symptom.notice'))}</p>`;
}
