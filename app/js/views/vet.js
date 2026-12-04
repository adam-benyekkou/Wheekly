/* Wheekly — views/vet.js
   One place for every vet visit in the family: newest first, grouped by year
   with the year's total, filterable by Chon. The rows are the same visits the
   Chon's page shows — same store, no copy, no migration. */
import { db, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, blobURL } from '../ui.js';
import { fmtMoney, fmtShort, todayISO } from '../model.js';
import { getCurrency } from '../prefs.js';
import { t } from '../i18n/index.js';

const money = (n) => fmtMoney(n, getCurrency());

/** The year a visit belongs to, as a string; `` when the date is unreadable. */
export function visitYear(visit) {
  const match = String(visit && visit.date || '').match(/^(\d{4})/);
  return match ? match[1] : '';
}

/** Visits of one Chon ('' = everyone), newest first. Never mutates input. */
export function vetVisitsFor(visits, pigId = '') {
  return visits
    .filter((v) => !pigId || v.pigId === pigId)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/**
 * Newest year first, newest visit first inside each year, with the money the
 * year adds up to. `[ { year, visits, total } ]`
 */
export function vetYears(visits) {
  const years = new Map();
  for (const visit of vetVisitsFor(visits)) {
    const year = visitYear(visit);
    if (!years.has(year)) years.set(year, { year, visits: [], total: 0 });
    const bucket = years.get(year);
    bucket.visits.push(visit);
    bucket.total += Number(visit.cost) || 0;
  }
  return [...years.values()].sort((a, b) => String(b.year).localeCompare(String(a.year)));
}

/** Everything the family spent on vet visits, as a number. */
export function vetTotal(visits) {
  return visits.reduce((sum, v) => sum + (Number(v.cost) || 0), 0);
}

/** The year totals, oldest first — what the PDF prints. */
export function vetYearTotals(visits) {
  return vetYears(visits).sort((a, b) => String(a.year).localeCompare(String(b.year)));
}

function invoiceMark(visit) {
  if (!visit.invoice) return '';
  return `<span class="vet-attach">${icon('receipt')}<span>${esc(t('vet.invoice'))}</span></span>`;
}

/** One visit: date, the Chon's face and name, the reason, the money. */
export function vetRowHTML(visit, pig, concernTitle = '') {
  const name = pig ? pig.name : '';
  const reason = visit.reason || t('pig.visit');
  const aria = t('vet.edit_aria', { date: fmtShort(visit.date), name, reason });
  const concern = concernTitle ? `<span class="vet-concern">${esc(t('vet.concern', { title: concernTitle }))}</span>` : '';
  return `<li class="vet-item-li">
    <button class="vet-item" type="button" data-action="edit-visit" data-visit="${esc(visit.id)}" aria-label="${esc(aria)}">
      <span class="vet-line">
        ${pig ? pigAvatar(pig, 'xs', { cls: 'vet-avatar' }) : ''}
        <span class="vet-name">${esc(name)}</span>
        <span class="vet-amount">${esc(money(visit.cost))}</span>
      </span>
      <span class="vet-reason">${esc(reason)}</span>
      ${concern}
      <span class="vet-meta">${esc(fmtShort(visit.date))}${invoiceMark(visit)}</span>
    </button>
  </li>`;
}

/** The list itself: a year heading with its total, then the visits. */
export function vetListHTML(visits, pigById, concernById = new Map()) {
  const years = vetYears(visits);
  return years.map(({ year, visits: rows, total }) => `<section class="vet-year">
    <div class="section-head">
      <h2>${esc(year || t('vet.no_date'))}</h2>
      <span class="tiny muted">${esc(t('vet.year_total', { money: money(total) }))}</span>
    </div>
    <ul class="vet-list">${rows.map((v) => vetRowHTML(v, pigById.get(v.pigId), v.symptomId ? concernById.get(v.symptomId) || '' : '')).join('')}</ul>
  </section>`).join('');
}

/** Avatar chips, "Tous" first. `pigs` keeps the family's own order. */
export function vetFilterHTML(pigs, active = '') {
  const chip = (id, label, pig) => `<button class="vet-chip" type="button" data-action="vet-filter" data-pig="${esc(id)}" aria-pressed="${active === id}">
    ${pig ? pigAvatar(pig, 'xs', { cls: 'vet-chip-avatar' }) : ''}<span>${esc(label)}</span>
  </button>`;
  return `<div class="vet-filter" role="group" aria-label="${esc(t('vet.filter_label'))}">
    ${chip('', t('vet.all'))}
    ${pigs.map((p) => chip(p.id, p.name, p)).join('')}
  </div>`;
}

/** Everything the screen and the export need, in one read. */
export async function vetData() {
  const [pigs, visits, symptoms] = await Promise.all([getPigs(), db.all('visits'), db.all('symptoms')]);
  const known = new Set(pigs.map((p) => p.id));
  return {
    pigs,
    visits: visits.filter((v) => known.has(v.pigId)),
    concerns: new Map(symptoms.map((s) => [s.id, s.title])),
  };
}

export async function viewVet() {
  const { pigs, visits, concerns } = await vetData();
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const total = vetTotal(visits);
  const sub = visits.length
    ? `${t('vet.count', { n: visits.length })} · ${money(total)}`
    : t('vet.empty');

  return `${pageHead(t('vet.title'), sub)}
  ${pigs.length > 1 ? vetFilterHTML(pigs) : ''}
  ${visits.length ? `<div id="vet-list">${vetListHTML(visits, pigById, concerns)}</div>` : ''}
  ${visits.length ? `<div class="btn-row mt-16"><button class="btn ghost block" type="button" data-action="export-vet-pdf">${icon('pdf')} ${esc(t('vet.export_pdf'))}</button></div>` : ''}
  <div class="btn-row"><button class="btn block" type="button" data-action="open-visit-form">${icon('plus')} ${esc(t('vet.add'))}</button></div>`;
}

/**
 * Swap the list for one Chon's visits without re-rendering the screen: the
 * page keeps its scroll position and the chips keep their focus.
 */
export async function applyVetFilter(pigId) {
  const { pigs, visits, concerns } = await vetData();
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const list = document.getElementById('vet-list');
  if (!list) return;
  const filtered = vetVisitsFor(visits, pigId);
  list.innerHTML = filtered.length
    ? vetListHTML(filtered, pigById, concerns)
    : `<p class="empty">${esc(t('vet.empty_filter'))}</p>`;
  document.querySelectorAll('.vet-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String((chip.dataset.pig || '') === pigId));
  });
}
