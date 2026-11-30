/* Wheekly — views/care.js */
import { careRows, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, pageHead } from '../ui.js';
import { careLabel, taskEvery, everyLabel, plural, fmtShort } from '../model.js';

export function carePill(row) {
  if (row.state === 'paused') return '<span class="pill">Paused</span>';
  if (row.state === 'overdue') return '<span class="pill over">Overdue</span>';
  if (row.state === 'today') return '<span class="pill due">Due today</span>';
  if (row.delta <= 3) return '<span class="pill soon">Soon</span>';
  return '<span class="pill">Later</span>';
}

export function everyText(task) {
  const ev = taskEvery(task);
  return ev.unit === 'day' ? plural(ev.n, 'day', 'days') : everyLabel(ev);
}

export function careRowHTML(row) {
  const isHouse = row.pigId == null;
  const meta = isHouse
    ? `Household · ${everyText(row.task)}`
    : `${esc(row.pigName)} · ${everyText(row.task)}`;
  return `<div class="care-row ${row.state === 'overdue' ? 'overdue' : ''}" data-row="${esc(row.task.id)}:${esc(row.pigId || '')}">
    <span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>
    <span class="grow">
      <b>${esc(row.task.name)}</b>
      <span class="meta">${meta}</span><br>
      ${carePill(row)} <span class="tiny muted" style="font-weight:700">${careLabel(row)}${row.last ? ' · last ' + esc(fmtShort(row.last.date)) : ''}</span>
    </span>
    <button class="check-btn" data-action="complete-care" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="Mark ${esc(row.task.name)} done today" title="Mark done today">${icon('check')}</button>
  </div>`;
}

export async function viewCare() {
  const rows = await careRows();
  const attention = rows.filter((r) => r.state === 'overdue' || r.state === 'today');
  const soon = rows.filter((r) => r.state === 'upcoming' && r.delta <= 7);
  const later = rows.filter((r) => r.state === 'upcoming' && r.delta > 7);
  const paused = rows.filter((r) => r.state === 'paused');
  const pigs = await getPigs();

  return `${pageHead('Little routines', 'Care', 'Due and overdue, at a glance. No push notifications — just a list when you open it.')}
    <div class="btn-row" style="margin:0 0 8px"><button class="btn ghost block" data-action="open-task-form">${icon('plus')} New care task</button></div>

    <div class="care-group">
      <h2>Needs attention</h2>
      ${attention.length ? attention.map(careRowHTML).join('') : `<div class="empty" style="padding:20px"><span class="empty-art">${icon('leaf')}</span>All clear today.</div>`}
    </div>

    ${soon.length ? `<div class="care-group"><h2>Coming up</h2>${soon.map(careRowHTML).join('')}</div>` : ''}
    ${later.length ? `<div class="care-group"><h2>Later</h2>${later.map(careRowHTML).join('')}</div>` : ''}
    ${paused.length ? `<div class="care-group"><h2>Paused</h2>${paused.map(careRowHTML).join('')}</div>` : ''}

    ${!pigs.length ? `<p class="notice">Add a pig and the per-pig defaults (vitamin C, nail trim) will appear here.</p>` : ''}
    <p class="notice">Defaults: vitamin C daily and nail trim every 4 weeks for each pig; cage clean weekly for the household. Tweak or add your own anytime.</p>`;
}
