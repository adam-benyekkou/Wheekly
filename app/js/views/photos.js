/* Wheekly — views/photos.js
   Symptom dossiers: one dossier per thing you noticed, with dated photo
   check-ins added over time. Day 0 is the first check-in, never "now". */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon, blobURL, pageHead } from '../ui.js';
import { fmtDate, fmtShort, daysBetween, plural } from '../model.js';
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
        <span class="pill ${e.status === 'resolved' ? 'soon' : 'due'}">${e.status === 'resolved' ? 'Resolved' : 'Open'}</span></div>
      <div class="thumb-grid">
        ${first ? `<span class="thumb"><img src="${blobURL(first.blob)}" alt=""><span class="thumb-date">Day 0 · ${esc(fmtShort(first.takenAt))}</span></span>` : ''}
        ${last && last !== first ? `<span class="thumb"><img src="${blobURL(last.blob)}" alt=""><span class="thumb-date">Latest · ${esc(fmtShort(last.takenAt))}</span></span>` : ''}
        ${photos.length > 2 ? `<span class="thumb" style="display:grid;place-items:center;font-weight:900;color:var(--brown-soft);background:var(--cream-2)">+${photos.length - 2}</span>` : ''}
      </div>
      <p class="tiny muted" style="margin:8px 0 0">${plural(photos.length, 'photo', 'photos')}${days ? ' · ' + plural(days, 'day', 'days') + ' since Day 0' : ''} · started ${esc(fmtDate(e.startDate || e.date))}</p>
    </a>`);
  }
  return `<a class="link" href="#/pig/${esc(pig.id)}">← ${esc(pig.name)}</a>
    ${pageHead('Symptom timeline', `Photos of ${pig.name}`, 'One dossier per thing you noticed. Add a dated photo as it changes — comparison gets honest.')}
    <div class="btn-row" style="margin:0 0 16px"><button class="btn block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} New symptom dossier</button></div>
    <div class="row-meta" style="display:flex;justify-content:space-between;align-items:center;margin:0 2px 10px">
      <span class="tiny muted">${plural(entries.length, 'dossier', 'dossiers')}</span>
      ${openCount ? `<span class="pill due">${openCount} open</span>` : (entries.length ? '<span class="pill soon">all resolved</span>' : '')}
    </div>
    ${cards.length ? cards.join('') : `<div class="empty"><span class="empty-art">${icon('camera')}</span>No dossiers yet. If something looks off, one dated photo today is already useful next week.</div>`}`;
}

export async function viewSymptom(id) {
  const entry = await db.get('symptoms', id);
  if (!entry) return `<a class="link" href="#/pigs">← Pigs</a><div class="empty" style="margin-top:16px">That dossier is gone.</div>`;
  const pig = await db.get('pigs', entry.pigId);
  const photos = await checkinsFor(id);
  const first = photos[0], last = photos[photos.length - 1];
  const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
  const resolved = entry.status === 'resolved';

  const compare = photos.length >= 1 ? `<div class="card">
      <div class="section-head" style="margin-bottom:0"><h2>Day 0 vs latest</h2>
        <span class="tiny muted">${photos.length > 1 ? plural(days, 'day', 'days') + ' apart' : 'first check-in'}</span></div>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="Day 0 photo"></div><figcaption><b>Day 0</b>${esc(fmtDate(first.takenAt))}${first.note ? `<br><span class="tiny muted">${esc(first.note)}</span>` : ''}</figcaption></figure>
        ${last && last !== first ? `<figure><div class="ph"><img src="${blobURL(last.blob)}" alt="Latest photo"></div><figcaption><b>Latest · day ${days}</b>${esc(fmtDate(last.takenAt))}${last.note ? `<br><span class="tiny muted">${esc(last.note)}</span>` : ''}</figcaption></figure>` : ''}
      </div>
      <p class="tiny muted" style="margin:0">Same lighting and angle make the difference readable. Bring these to a vet visit if you're unsure.</p>
    </div>` : '';

  return `<a class="link" href="#/pig/${esc(entry.pigId)}/photos">← ${esc(pig ? pig.name : 'Pig')}'s timeline</a>
    ${pageHead(fmtDate(entry.startDate || entry.date), entry.title, pig ? `${pig.name} · ${resolved ? 'resolved' : 'open'}` : (resolved ? 'resolved' : 'open'))}
    <div class="btn-row" style="margin:0 0 8px">
      <button class="btn sm" data-action="add-checkin" data-symptom="${esc(entry.id)}">${icon('camera')} Add check-in</button>
      <button class="btn ghost sm" data-action="edit-symptom" data-symptom="${esc(entry.id)}">${icon('edit')} Edit</button>
      <button class="btn ghost sm" data-action="toggle-symptom" data-symptom="${esc(entry.id)}">${resolved ? 'Reopen' : 'Mark resolved'}</button>
    </div>
    ${compare}
    <div class="section">
      <div class="section-head"><h2>Check-ins</h2><span class="tiny muted">oldest first</span></div>
      ${photos.length ? `<div class="card"><div class="checkin-list">${photos.map((p) => `
        <div class="checkin">
          <span class="thumb"><img src="${blobURL(p.blob)}" alt=""></span>
          <span class="grow"><b>${esc(fmtDate(p.takenAt))}</b>
            <span class="tiny muted">Day ${daysBetween(first.takenAt, p.takenAt)}</span>
            ${p.note ? `<span class="tiny" style="display:block;margin-top:2px">${esc(p.note)}</span>` : ''}</span>
          <button class="icon-btn sm" type="button" data-action="delete-checkin" data-photo="${esc(p.id)}" data-symptom="${esc(entry.id)}" aria-label="Delete check-in of ${esc(fmtDate(p.takenAt))}">${icon('trash')}</button>
        </div>`).join('')}</div></div>` : '<div class="empty">No photos in this dossier.</div>'}
    </div>
    <button class="btn danger block sm" data-action="delete-symptom" data-symptom="${esc(entry.id)}">Delete this dossier</button>
    <p class="notice">Photos and notes stay on this device. Wheekly doesn't interpret them — it just keeps the timeline tidy.</p>`;
}
