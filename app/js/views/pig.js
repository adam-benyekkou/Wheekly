/* Wheekly — views/pig.js
   One pig, four quiet segments: Weight, Care, Photos, Vet. */
import { db, weightsFor, tasksForPig, careRows } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, blobURL, deltaChip, weightChart, alertBlock } from '../ui.js';
import {
  weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, fmtMoney, ageLabel, plural, todayISO, daysBetween, careLabel,
} from '../model.js';
import { careRowHTML } from './care.js';
import { getCurrency } from '../prefs.js';

const SEGMENTS = [
  ['weight', 'Weight', 'scale'],
  ['care', 'Care', 'heart'],
  ['photos', 'Photos', 'camera'],
  ['vet', 'Vet', 'receipt'],
];

export function missingPig() {
  return `<a class="link" href="#/pigs">← All pigs</a>
  <div class="empty" style="margin-top:16px"><span class="empty-art">${icon('pig')}</span>That pig isn't in this browser's log.<br><a class="link" href="#/pigs">Back to pigs</a></div>`;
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
        <span class="meta">${plural(photos.length, 'photo', 'photos')}${days ? ' · ' + plural(days, 'day', 'days') + ' since Day 0' : ''}</span>
        <span class="dossier-foot">
          <span class="pill ${s.status === 'resolved' ? 'soon' : 'due'}">${s.status === 'resolved' ? 'Resolved' : 'Open'}</span>
          <span class="tiny muted">started ${esc(fmtShort(s.startDate || s.date))}</span>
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
  const due = rows.filter((t) => t.state === 'overdue' || t.state === 'today');
  const total = visits.reduce((acc, v) => acc + (Number(v.cost) || 0), 0);
  visits.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const head = `<a class="link back-link" href="#/pigs">← All pigs</a>
  <div class="pig-hero">
    ${pigAvatar(pig, 'xl')}
    <div class="pig-hero-main">
      <h1>${esc(pig.name)}</h1>
      <div class="meta">${esc(age || 'age unknown')}${pig.birthdate ? ' · born ' + esc(fmtDate(pig.birthdate)) : ''}</div>
      <div class="hero-actions">
        <a class="btn sm soft" href="#/weigh?pig=${esc(pig.id)}">${icon('scale')} Weigh</a>
        <button class="btn ghost sm" type="button" data-action="edit-pig" data-pig="${esc(pig.id)}">${icon('edit')} Edit</button>
      </div>
    </div>
  </div>
  ${pig.notes ? `<p class="pig-notes">${esc(pig.notes)}</p>` : ''}`;

  const segs = `<nav class="segments" role="tablist" aria-label="Pig sections">
    ${SEGMENTS.map(([key, label, ic]) => `<a class="seg" role="tab" href="#/pig/${esc(pig.id)}?tab=${key}"
      aria-selected="${tab === key}" ${tab === key ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>
      ${key === 'care' && due.length ? `<span class="seg-badge">${due.length}</span>` : ''}</a>`).join('')}
  </nav>`;

  let body = '';

  if (tab === 'weight') {
    const latest = sum.latest;
    body = `<div class="card weight-card">
      <div class="weight-head">
        <div>
          <span class="eyebrow">Latest weight</span>
          ${latest
            ? `<div class="big-value">${fmtGrams(latest.grams)}<small>g</small></div>
               <div class="weight-sub">${deltaChip(sum.delta)} <span class="tiny muted">${esc(fmtDate(latest.at))}</span></div>`
            : `<div class="big-value empty-value">No weigh-in yet</div><p class="tiny muted">The first number starts the line.</p>`}
        </div>
        <a class="btn soft sm" href="#/weigh?pig=${esc(pig.id)}">${icon('scale')} Weigh</a>
      </div>
      ${pts.length ? `<p class="tiny muted chart-hint">Tap a point to fix or delete that weigh-in.</p>${weightChart(pts, { interactive: true })}` : weightChart([])}
      ${alertBlock(alert, pig.name)}
    </div>

    <div class="section">
      <div class="section-head"><h2>History</h2><span class="tiny muted">${plural(pts.length, 'entry', 'entries')}</span></div>
      ${pts.length ? `<div class="card"><ul class="log-list">
        ${[...pts].reverse().slice(0, 20).map((p) => `<li class="log-item">
          <span class="when"><b>${esc(fmtDate(p.at))}</b><span>${p.at === todayISO() ? 'today' : 'weigh-in'}</span></span>
          <span class="val">${fmtGrams(p.grams)} g</span>
          <button class="icon-btn sm" type="button" data-action="edit-weight" data-weight="${esc(p.id)}" aria-label="Edit weigh-in of ${esc(fmtDate(p.at))}">${icon('edit')}</button>
          <button class="icon-btn sm" type="button" data-action="delete-weight" data-weight="${esc(p.id)}" aria-label="Delete weigh-in of ${esc(fmtDate(p.at))}">${icon('trash')}</button>
        </li>`).join('')}
      </ul></div>` : ''}
    </div>`;
  }

  if (tab === 'care') {
    const all = await careRows(true);
    const pigRows = all.filter((r) => r.pigId === id && !r.task.archivedAt);
    const paused = pigRows.filter((r) => r.state === 'paused');
    const fresh = pigRows.filter((r) => r.state !== 'paused');
    body = `<div class="section" style="margin-top:8px">
      <div class="section-head"><h2>Care for ${esc(pig.name)}</h2><a href="#/care">All care</a></div>
      ${fresh.length ? fresh.map((row) => careRowHTML(row)).join('') : `<div class="empty"><span class="empty-art">${icon('leaf')}</span>No care tasks for ${esc(pig.name)} yet.</div>`}
      ${paused.length ? `<div class="care-group"><h2>Paused</h2>${paused.map((row) => careRowHTML(row)).join('')}</div>` : ''}
      ${due.length ? '' : '<p class="notice">Nothing due today. Everything is on schedule.</p>'}
      <div class="btn-row"><button class="btn ghost block" data-action="open-task-form">${icon('plus')} New care task</button></div>
    </div>`;
  }

  if (tab === 'photos') {
    const { entries, html } = await dossierCards(pig);
    const open = entries.filter((e) => e.status !== 'resolved').length;
    body = `<div class="section" style="margin-top:8px">
      <div class="section-head"><h2>Symptom dossiers</h2>
        ${open ? `<span class="pill due">${open} open</span>` : (entries.length ? '<span class="pill soon">all resolved</span>' : '')}
      </div>
      ${html || `<div class="empty"><span class="empty-art">${icon('camera')}</span>No dossiers yet. One dated photo today is already useful next week.</div>`}
      <div class="btn-row"><button class="btn ghost block" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} New symptom dossier</button></div>
      ${entries.length ? `<p class="tiny muted center" style="margin-top:10px"><a class="link" href="#/pig/${esc(pig.id)}/photos">Open the full timeline</a></p>` : ''}
    </div>`;
  }

  if (tab === 'vet') {
    body = `<div class="section" style="margin-top:8px">
      <div class="section-head"><h2>Vet &amp; costs</h2><button class="link" data-action="open-visit-form" data-pig="${esc(pig.id)}">Add visit</button></div>
      ${visits.length ? `<div class="card">
        <ul class="log-list">${visits.map((v) => `<li class="log-item visit-item">
          <span class="when"><b>${esc(v.reason || 'Visit')}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}</span>
          ${v.invoice ? `<a class="invoice-thumb" href="${blobURL(v.invoice)}" target="_blank" rel="noopener"><img src="${blobURL(v.invoice)}" alt="Invoice"><span>invoice</span></a>` : ''}</span>
          <span class="val">${money(v.cost)}</span>
          <button class="icon-btn sm" type="button" data-action="edit-visit" data-visit="${esc(v.id)}" aria-label="Edit visit">${icon('edit')}</button>
          <button class="icon-btn sm" type="button" data-action="delete-visit" data-visit="${esc(v.id)}" aria-label="Delete visit">${icon('trash')}</button>
        </li>`).join('')}</ul>
        <div class="total-box"><span>Total vet costs</span><b>${money(total)}</b></div>
      </div>` : `<div class="empty"><span class="empty-art">${icon('receipt')}</span>No visits logged. Hopefully it stays that way.</div>`}
      <div class="btn-row"><button class="btn ghost block" data-action="open-visit-form" data-pig="${esc(pig.id)}">${icon('receipt')} Add a vet visit</button></div>
      <div class="btn-row"><button class="btn ghost block" data-action="export-pdf" data-pig="${esc(pig.id)}">${icon('pdf')} Export the PDF history</button></div>
    </div>`;
  }

  return `${head}${segs}${body}
  <p class="notice">Wheekly keeps a record, not a diagnosis. If something worries you, your vet is the right call.</p>`;
}
