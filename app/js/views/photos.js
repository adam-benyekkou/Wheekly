/* Wheekly — views/photos.js (symptom timeline for one pig) */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon, blobURL } from '../ui.js';
import { fmtDate, fmtShort, daysBetween, plural } from '../model.js';
import { missingPig } from './pig.js';

export async function viewPigPhotos(pigId) {
  const pig = await db.get('pigs', pigId);
  if (!pig) return missingPig();
  const entries = await db.byIndex('symptoms', 'pigId', pigId);
  entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const cards = [];
  const allPhotos = [];
  for (const e of entries) {
    const photos = (await db.byIndex('photos', 'symptomId', e.id)).sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)));
    allPhotos.push(...photos);
    const first = photos[0], last = photos[photos.length - 1];
    cards.push(`<a class="timeline-entry" href="#/symptom/${esc(e.id)}">
      <div class="te-head"><h3>${esc(e.title)}</h3><span class="tiny muted">${esc(fmtDate(e.date))}</span></div>
      <div class="thumb-grid">
        ${first ? `<span class="thumb"><img src="${blobURL(first.blob)}" alt=""><span class="thumb-date">Day 0 · ${esc(fmtShort(first.takenAt))}</span></span>` : ''}
        ${last && last !== first ? `<span class="thumb"><img src="${blobURL(last.blob)}" alt=""><span class="thumb-date">Now · ${esc(fmtShort(last.takenAt))}</span></span>` : ''}
        ${photos.length > 2 ? `<span class="thumb" style="display:grid;place-items:center;font-weight:900;color:var(--brown-soft);background:var(--cream-2)">+${photos.length - 2}</span>` : ''}
      </div>
    </a>`);
  }
  let timelineCompare = '';
  if (allPhotos.length >= 2) {
    const sorted = [...allPhotos].sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)));
    const first = sorted[0], last = sorted[sorted.length - 1];
    const days = daysBetween(first.takenAt, last.takenAt);
    timelineCompare = `<div class="card" style="margin-bottom:16px">
      <div class="section-head" style="margin-bottom:0"><h2>Day 0 vs latest</h2><span class="tiny muted">${days ? plural(days, 'day', 'days') + ' apart' : 'same day'}</span></div>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="First photo"></div><figcaption><b>Day 0</b>${esc(fmtDate(first.takenAt))}</figcaption></figure>
        <figure><div class="ph"><img src="${blobURL(last.blob)}" alt="Latest photo"></div><figcaption><b>Latest${days ? ' · day ' + days : ''}</b>${esc(fmtDate(last.takenAt))}</figcaption></figure>
      </div>
      <p class="tiny muted" style="margin:0">Same lighting and angle make the difference readable. Bring these to a vet visit if you're unsure.</p>
    </div>`;
  }
  return `<a class="link" href="#/pig/${esc(pig.id)}">← ${esc(pig.name)}</a>
    <div class="page-head" style="margin-top:12px"><div><span class="eyebrow">Symptom timeline</span><h1>Photos of ${esc(pig.name)}</h1><p>Same angle, same light, one photo a day — comparison gets honest.</p></div></div>
    <div class="btn-row" style="margin:0 0 16px"><button class="btn block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} Add a symptom entry</button></div>
    ${timelineCompare}
    ${cards.length ? cards.join('') : `<div class="empty"><span class="empty-art">${icon('camera')}</span>No entries yet. If something looks off, one dated photo today is already useful next week.</div>`}`;
}

export async function viewSymptom(id) {
  const entry = await db.get('symptoms', id);
  if (!entry) return `<a class="link" href="#/pigs">← Pigs</a><div class="empty" style="margin-top:16px">That entry is gone.</div>`;
  const pig = await db.get('pigs', entry.pigId);
  const photos = (await db.byIndex('photos', 'symptomId', id)).sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)));
  const first = photos[0], last = photos[photos.length - 1];
  const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
  return `<a class="link" href="#/pig/${esc(entry.pigId)}/photos">← ${esc(pig ? pig.name : 'Pig')}'s timeline</a>
    <div class="page-head" style="margin-top:12px"><div><span class="eyebrow">${esc(fmtDate(entry.date))}</span><h1>${esc(entry.title)}</h1>${pig ? `<p>${esc(pig.name)}</p>` : ''}</div></div>
    ${photos.length >= 2 ? `<div class="card">
      <h2 style="font-size:.82rem;text-transform:uppercase;letter-spacing:.06em;color:var(--brown-soft);margin:0">Day 0 vs latest</h2>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="First photo"></div><figcaption><b>Day 0</b>${esc(fmtDate(first.takenAt))}</figcaption></figure>
        <figure><div class="ph"><img src="${blobURL(last.blob)}" alt="Latest photo"></div><figcaption><b>Latest${days ? ' · day ' + days : ''}</b>${esc(fmtDate(last.takenAt))}</figcaption></figure>
      </div>
      <p class="tiny muted" style="margin:0">Same lighting and angle make the difference readable. Bring these to a vet visit if you're unsure.</p>
    </div>` : ''}
    <div class="section">
      <div class="section-head"><h2>${plural(photos.length, 'photo', 'photos')}</h2><span class="tiny muted">oldest first</span></div>
      ${photos.length ? `<div class="card"><div class="thumb-grid">${photos.map((p, i) => `<span class="thumb"><img src="${blobURL(p.blob)}" alt=""><span class="thumb-date">${i === 0 ? 'Day 0 · ' : ''}${esc(fmtShort(p.takenAt))}</span></span>`).join('')}</div></div>` : '<div class="empty">No photos in this entry.</div>'}
    </div>
    <p class="notice">Photos and notes stay on this device. Wheekly doesn't interpret them — it just keeps the timeline tidy.</p>`;
}
