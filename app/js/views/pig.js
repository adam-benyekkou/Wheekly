/* Wheekly — views/pig.js (one pig's page) */
import { db, weightsFor, tasksForPig } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, blobURL, deltaChip, weightChart, alertBlock } from '../ui.js';
import {
  weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, fmtMoney, ageLabel, plural, todayISO, daysBetween,
} from '../model.js';
import { careRowHTML } from './care.js';

export function missingPig() {
  return `<a class="link" href="#/pigs">← All pigs</a>
  <div class="empty" style="margin-top:16px"><span class="empty-art">${icon('pig')}</span>That pig isn't in this browser's log.<br><a class="link" href="#/pigs">Back to pigs</a></div>`;
}

export async function viewPig(id) {
  const pig = await db.get('pigs', id);
  if (!pig) return missingPig();
  const [pts, tasks, symptoms, visits] = await Promise.all([
    weightsFor(id), tasksForPig(id), db.byIndex('symptoms', 'pigId', id), db.byIndex('visits', 'pigId', id),
  ]);
  const sum = weightSummary(pts);
  const alert = weightDropAlert(pts);
  const age = ageLabel(pig.birthdate);
  const due = tasks.filter((t) => t.state === 'overdue' || t.state === 'today');
  const total = visits.reduce((acc, v) => acc + (Number(v.cost) || 0), 0);
  symptoms.sort((a, b) => String(b.startDate || b.date).localeCompare(String(a.startDate || a.date)));
  visits.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const dossiers = [];
  for (const s of symptoms) {
    const photos = (await db.byIndex('photos', 'symptomId', s.id)).sort((a, b) => String(a.takenAt).localeCompare(String(b.takenAt)));
    const first = photos[0], last = photos[photos.length - 1];
    const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
    dossiers.push(`<a class="timeline-entry" href="#/symptom/${esc(s.id)}">
      <div class="te-head"><h3>${esc(s.title)}</h3>
        <span class="pill ${s.status === 'resolved' ? 'soon' : 'due'}">${s.status === 'resolved' ? 'Resolved' : 'Open'}</span></div>
      <div class="thumb-grid">
        ${first ? `<span class="thumb"><img src="${blobURL(first.blob)}" alt=""><span class="thumb-date">Day 0 · ${esc(fmtShort(first.takenAt))}</span></span>` : ''}
        ${last && last !== first ? `<span class="thumb"><img src="${blobURL(last.blob)}" alt=""><span class="thumb-date">Latest · ${esc(fmtShort(last.takenAt))}</span></span>` : ''}
        ${photos.length > 2 ? `<span class="thumb" style="display:grid;place-items:center;font-weight:900;color:var(--brown-soft);background:var(--cream-2)">+${photos.length - 2}</span>` : ''}
      </div>
      <p class="tiny muted" style="margin:8px 0 0">${plural(photos.length, 'photo', 'photos')} · ${days ? plural(days, 'day', 'days') + ' between Day 0 and latest' : 'single check-in'}</p>
    </a>`);
  }

  const weightRows = [...pts].reverse().slice(0, 12).map((p) => `
    <li class="log-item">
      <span class="when"><b>${esc(fmtDate(p.at))}</b><span>${p.at === todayISO() ? 'today' : ''}</span></span>
      <span class="val">${fmtGrams(p.grams)} g</span>
      <button class="icon-btn sm" type="button" data-action="edit-weight" data-weight="${esc(p.id)}" aria-label="Edit weigh-in of ${esc(fmtDate(p.at))}">${icon('edit')}</button>
      <button class="icon-btn sm" type="button" data-action="delete-weight" data-weight="${esc(p.id)}" aria-label="Delete weigh-in of ${esc(fmtDate(p.at))}">${icon('trash')}</button>
    </li>`).join('');

  const visitRows = visits.map((v) => `<li class="log-item" style="align-items:flex-start">
      <span class="when"><b>${esc(v.reason || 'Visit')}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}</span>
      ${v.invoice ? `<a class="invoice-thumb" href="${blobURL(v.invoice)}" target="_blank" rel="noopener" title="Invoice photo"><img src="${blobURL(v.invoice)}" alt="Invoice"><span>invoice</span></a>` : ''}</span>
      <span class="val">${fmtMoney(v.cost)}</span>
      <button class="icon-btn sm" type="button" data-action="edit-visit" data-visit="${esc(v.id)}" aria-label="Edit visit">${icon('edit')}</button>
      <button class="icon-btn sm" type="button" data-action="delete-visit" data-visit="${esc(v.id)}" aria-label="Delete visit">${icon('trash')}</button>
    </li>`).join('');

  return `<a class="link" href="#/pigs">← All pigs</a>
  <div class="hero-pig" style="margin:14px 0 18px">
    ${pigAvatar(pig, 'lg')}
    <div class="grow" style="min-width:0">
      <h1 style="margin:0">${esc(pig.name)}</h1>
      <div class="meta">${esc(age || 'age unknown')}${pig.birthdate ? ' · born ' + esc(fmtDate(pig.birthdate)) : ''}</div>
    </div>
    <button class="btn ghost sm" type="button" data-action="edit-pig" data-pig="${esc(pig.id)}">${icon('edit')} Edit</button>
  </div>
  ${pig.notes ? `<p class="muted" style="font-size:.9rem;margin-top:-6px">${esc(pig.notes)}</p>` : ''}

  <div class="card">
    <div class="card-row" style="align-items:flex-start">
      <div class="grow">
        <div class="w-label tiny muted" style="font-weight:900;letter-spacing:.05em;text-transform:uppercase">Latest weight</div>
        ${sum.latest ? `<div class="big-value">${fmtGrams(sum.latest.grams)}<small>g</small></div>
          <div style="margin-top:4px">${deltaChip(sum.delta)} <span class="tiny muted">${esc(fmtDate(sum.latest.at))}</span></div>`
        : `<div class="big-value" style="font-size:1.4rem;color:var(--brown-soft)">No weigh-in yet</div>`}
      </div>
      <a class="btn soft sm" href="#/weigh?pig=${esc(pig.id)}">Weigh in</a>
    </div>
    ${weightChart(pts)}
    ${alertBlock(alert, pig.name)}
  </div>

  <div class="btn-row" style="margin-top:12px">
    <button class="btn ghost sm" data-action="open-symptom-form" data-pig="${esc(pig.id)}">${icon('camera')} New symptom</button>
    <button class="btn ghost sm" data-action="open-visit-form" data-pig="${esc(pig.id)}">${icon('pdf')} Vet visit</button>
    <button class="btn ghost sm" data-action="export-pdf" data-pig="${esc(pig.id)}">Export PDF</button>
  </div>

  <div class="section">
    <div class="section-head"><h2>Care for ${esc(pig.name)}</h2><a href="#/care">All care</a></div>
    ${due.length ? due.map((row) => careRowHTML(row)).join('') : '<p class="notice">Nothing due today. Everything is on schedule.</p>'}
  </div>

  <div class="section">
    <div class="section-head"><h2>Weight history</h2><span class="tiny muted">${plural(pts.length, 'entry', 'entries')}</span></div>
    ${pts.length ? `<div class="card"><ul class="log-list">${weightRows}</ul></div>
      <p class="tiny muted" style="margin:8px 2px 0">Tap the pencil to fix a number or a date — a mis-tapped weigh-in is never stuck.</p>`
      : `<div class="empty">The first weigh-in starts the line.</div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>Symptom dossiers</h2><a href="#/pig/${esc(pig.id)}/photos">Open timeline</a></div>
    ${dossiers.length ? dossiers.join('') : `<div class="empty" style="padding:20px">No symptom dossiers yet.<br><span class="tiny">A dated photo is the calmest way to compare “then” with “now”.</span></div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>Vet &amp; costs</h2><button class="link" data-action="open-visit-form" data-pig="${esc(pig.id)}" style="background:none;border:0;cursor:pointer;font-family:inherit">Add visit</button></div>
    ${visits.length ? `<div class="card">
      <ul class="log-list">${visitRows}</ul>
      <div class="total-box"><span>Total vet costs</span><b>${fmtMoney(total)}</b></div>
    </div>` : `<div class="empty" style="padding:20px">No visits logged. Hopefully it stays that way.</div>`}
  </div>

  <p class="notice">Wheekly keeps a record, not a diagnosis. If something worries you, your vet is the right call.</p>`;
}
