/* Wheekly — views/vet.js
   One place for every vet visit in the family: newest first, grouped by year
   with the year's total, filterable by Chon. The rows are the same visits the
   Chon's page shows — same store, no copy, no migration. */
import { db, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, pageHead, blobURL } from '../ui.js';
import { fmtMoney, fmtShort, todayISO, upcomingAppointments, vetAppointmentRows, appointmentWhen, appointmentIsPast } from '../model.js';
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

/* A year heavier than this stops at this many rows: 300 visits in one year
   must not cost 300 rendered lines before anything is read. */
export const VET_YEAR_PAGE = 50;

/**
 * Years rendered open: this one and the one before. Everything older keeps its
 * heading and total and draws its rows on demand, so the screen's weight stops
 * growing with the family's whole history.
 */
export function openVetYears(years = [], today = todayISO()) {
  const current = Number(String(today).slice(0, 4));
  return new Set(years.filter((year) => year && Number(year) >= current - 1));
}

function vetRowsHTML(rows, pigById, concernById) {
  return `<ul class="vet-list">${rows.map((v) => vetRowHTML(v, pigById.get(v.pigId), v.symptomId ? concernById.get(v.symptomId) || '' : '')).join('')}</ul>`;
}

/** "Voir les N visites" for a folded year, "Voir les N autres" for a long one. */
function vetMoreHTML(year, n, action, label) {
  return `<button class="btn ghost sm block vet-year-more" type="button" data-action="${action}" data-year="${esc(year)}">${esc(label.replace('{n}', String(n)))}</button>`;
}

/**
 * The list itself: a year heading with its total, then the visits — recent
 * years open, older years folded behind one button, a huge year behind two.
 */
export function vetListHTML(visits, pigById, concernById = new Map(), options = {}) {
  const today = options.today || todayISO();
  const years = vetYears(visits);
  const open = options.openYears || openVetYears(years.map((y) => y.year), today);
  return years.map(({ year, visits: rows, total }) => {
    let body;
    if (!open.has(year)) {
      body = vetMoreHTML(year, rows.length, 'toggle-vet-year', t('vet.show_year'));
    } else if (rows.length > VET_YEAR_PAGE) {
      body = vetRowsHTML(rows.slice(0, VET_YEAR_PAGE), pigById, concernById)
        + vetMoreHTML(year, rows.length - VET_YEAR_PAGE, 'more-vet-year', t('vet.show_more'));
    } else {
      body = vetRowsHTML(rows, pigById, concernById);
    }
    return `<section class="vet-year" data-vet-year="${esc(year)}">
    <div class="section-head">
      <h2>${esc(year || t('vet.no_date'))}</h2>
      <span class="tiny muted">${esc(t('vet.year_total', { money: money(total) }))}</span>
    </div>
    <div class="vet-year-body">${body}</div>
  </section>`;
  }).join('');
}

/**
 * Draw one year's rows on demand: the folded years and the tail of a long one
 * come from here, so the first paint stays cheap. `pigId` follows the active
 * filter chip when there is one.
 */
export async function expandVetYear(year, { full = false, pigId } = {}) {
  const { pigs, visits, concerns } = await vetData();
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const filter = pigId !== undefined
    ? pigId
    : (document.querySelector('.vet-chip[aria-pressed="true"]') || {}).dataset?.pig || '';
  const rows = vetVisitsFor(visits, filter).filter((v) => visitYear(v) === year);
  const section = Array.from(document.querySelectorAll('.vet-year'))
    .find((el) => el.dataset.vetYear === year);
  const body = section && (section.querySelector('.vet-year-body') || section);
  if (!body) return;
  body.innerHTML = vetRowsHTML(full ? rows : rows.slice(0, VET_YEAR_PAGE), pigById, concerns)
    + (full || rows.length <= VET_YEAR_PAGE ? '' : vetMoreHTML(year, rows.length - VET_YEAR_PAGE, 'more-vet-year', t('vet.show_more')));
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
  const [pigs, visits, symptoms, appointments] = await Promise.all([
    getPigs(), db.all('visits'), db.all('symptoms'), db.all('appointments'),
  ]);
  const known = new Set(pigs.map((p) => p.id));
  return {
    pigs,
    visits: visits.filter((v) => known.has(v.pigId)),
    concerns: new Map(symptoms.map((s) => [s.id, s.title])),
    appointments: appointments.filter((a) => known.has(a.pigId)),
  };
}

/**
 * One upcoming appointment: the whole line opens the form, the two gestures
 * under it depend on where the row stands. Nothing is ever called late — an
 * undated row simply says "Date pas encore fixée", and a past one offers to
 * log the visit.
 */
export function appointmentRowHTML(appointment, pig, concernTitle = '', today = todayISO()) {
  const when = appointmentWhen(appointment, today);
  const past = appointmentIsPast(appointment, today);
  const undated = !appointment.date;
  const aria = t('appt.open_aria', { title: appointment.title });
  const meta = past
    ? `<span class="vet-meta">${esc(t('appt.past_note'))}</span>`
    : undated
      ? `<span class="vet-meta">${esc(t('appt.no_date'))}</span>`
      : when ? `<span class="vet-meta">${esc(when)}</span>` : '';
  const actions = [
    past ? `<button class="btn sm" type="button" data-action="appointment-to-visit" data-appointment="${esc(appointment.id)}">${icon('receipt')} ${esc(t('appt.note_visit'))}</button>` : '',
    undated ? `<button class="btn ghost sm" type="button" data-action="appointment-date" data-appointment="${esc(appointment.id)}">${esc(t('appt.take_date'))}</button>` : '',
    !past && !undated ? `<button class="sub-action" type="button" data-action="calendar-appointment" data-appointment="${esc(appointment.id)}">${icon('calendar')} ${esc(t('calendar.add'))}</button>` : '',
    `<button class="btn ghost sm" type="button" data-action="cancel-appointment" data-appointment="${esc(appointment.id)}">${esc(t('appt.cancel'))}</button>`,
  ].filter(Boolean).join('');
  return `<li class="vet-appt-li${past ? ' is-past' : ''}">
    <button class="vet-item vet-appt-main" type="button" data-action="edit-appointment" data-appointment="${esc(appointment.id)}" aria-label="${esc(aria)}">
      <span class="vet-line">
        ${pig ? pigAvatar(pig, 'xs', { cls: 'vet-avatar' }) : ''}
        <span class="vet-name">${esc(pig ? pig.name : '')}</span>
      </span>
      <span class="vet-reason">${esc(appointment.title)}</span>
      ${appointment.place ? `<span class="vet-concern">${esc(appointment.place)}</span>` : ''}
      ${concernTitle ? `<span class="vet-concern">${esc(t('vet.concern', { title: concernTitle }))}</span>` : ''}
      ${meta}
    </button>
    <div class="btn-row vet-appt-actions">${actions}</div>
  </li>`;
}

/** The "À venir" list, dated rows first, "à prendre" last. */
export function vetUpcomingHTML(appointments, pigById, concernById = new Map(), today = todayISO()) {
  const rows = vetAppointmentRows(appointments, today);
  if (!rows.length) return `<p class="empty">${esc(t('appt.upcoming_empty'))}</p>`;
  return `<ul class="vet-list vet-appt-list">${rows
    .map((a) => appointmentRowHTML(a, pigById.get(a.pigId), a.concernId ? concernById.get(a.concernId) || '' : '', today))
    .join('')}</ul>`;
}

export async function viewVet() {
  const { pigs, visits, concerns, appointments } = await vetData();
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const total = vetTotal(visits);
  const sub = visits.length
    ? `${t('vet.count', { n: visits.length })} · ${money(total)}`
    : t('vet.empty');
  const today = todayISO();
  const upcoming = vetAppointmentRows(appointments, today);

  return `${pageHead(t('vet.title'), sub)}
  ${pigs.length > 1 ? vetFilterHTML(pigs) : ''}
  <section class="section" id="vet-upcoming">
    <div class="section-head"><h2>${esc(t('appt.upcoming_head'))}</h2>
      ${upcoming.length ? `<span class="tiny muted">${esc(t('appt.count', { n: upcoming.length }))}</span>` : ''}</div>
    <div id="vet-upcoming-list">${vetUpcomingHTML(upcoming, pigById, concerns, today)}</div>
  </section>
  ${visits.length ? `<div class="section-head mt-16"><h2>${esc(t('appt.history_head'))}</h2></div>` : ''}
  ${visits.length ? `<div id="vet-list">${vetListHTML(visits, pigById, concerns)}</div>` : ''}
  ${visits.length ? `<div class="btn-row mt-16"><button class="btn ghost block" type="button" data-action="export-vet-pdf">${icon('pdf')} ${esc(t('vet.export_pdf'))}</button></div>` : ''}
  <div class="btn-row"><button class="btn block" type="button" data-action="open-add-veto-sheet" aria-label="${esc(t('appt.add_aria'))}">${icon('plus')} ${esc(t('appt.add_menu_title'))}</button></div>`;
}

/**
 * Swap both lists for one Chon's rows without re-rendering the screen: the
 * page keeps its scroll position and the chips keep their focus.
 */
export async function applyVetFilter(pigId) {
  const { pigs, visits, concerns, appointments } = await vetData();
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const today = todayISO();
  const upcomingBox = document.getElementById('vet-upcoming-list');
  if (upcomingBox) {
    upcomingBox.innerHTML = vetUpcomingHTML(
      vetAppointmentRows(appointments.filter((a) => !pigId || a.pigId === pigId), today),
      pigById, concerns, today,
    );
  }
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
