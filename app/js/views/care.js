/* Wheekly — views/care.js */
import { careRows, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, pageHead } from '../ui.js';
import { careLabel, taskEvery, everyLabel, fmtShort } from '../model.js';

export function carePill(row) {
  if (row.task && row.task.archivedAt) return '<span class="pill">Archived</span>';
  if (row.state === 'paused') return '<span class="pill">Paused</span>';
  if (row.state === 'overdue') return '<span class="pill over">Overdue</span>';
  if (row.state === 'today') return '<span class="pill due">Due today</span>';
  if (row.delta <= 3) return '<span class="pill soon">Soon</span>';
  return '<span class="pill">Later</span>';
}

/** "every day", "every 4 weeks" — one label, no doubled "every". */
export function everyText(task) {
  return everyLabel(taskEvery(task));
}

export function careRowHTML(row) {
  const isHouse = row.pigId == null;
  const meta = isHouse
    ? `Household · ${everyText(row.task)}`
    : `${esc(row.pigName)} · ${everyText(row.task)}`;
  const status = row.task.archivedAt || row.state === 'paused'
    ? carePill(row)
    : `<span class="due-line ${row.state}">${careLabel(row)}</span>`;
  return `<div class="care-row ${row.state === 'overdue' && !row.task.archivedAt ? 'overdue' : ''}" data-row="${esc(row.task.id)}:${esc(row.pigId || '')}">
    <button type="button" class="care-main" data-action="edit-task" data-task="${esc(row.task.id)}" aria-label="Open ${esc(row.task.name)}">
      <span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>
      <span class="grow">
        <b>${esc(row.task.name)}</b>
        <span class="meta">${meta}</span>
        ${status}<span class="tiny muted">${row.last ? ' · last ' + esc(fmtShort(row.last.date)) : ''}</span>
      </span>
    </button>
    <button class="check-btn" type="button" data-action="complete-care" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="Mark ${esc(row.task.name)} done today" title="Mark done today">${icon('check')}</button>
    <button class="more-btn" type="button" data-action="care-menu" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="More options for ${esc(row.task.name)}">${icon('more')}</button>
  </div>`;
}

/** Replace one care row in place after a check-in — no scroll, no re-route. */
export function updateCareRowEl(row) {
  if (!row) return;
  const key = `${row.task.id}:${row.pigId || ''}`;
  const el = Array.from(document.querySelectorAll('[data-row]')).find((n) => n.dataset.row === key);
  if (!el) return;
  const box = document.createElement('div');
  box.innerHTML = careRowHTML(row);
  const next = box.firstElementChild;
  if (next) el.replaceWith(next);
}

export async function viewCare() {
  const all = await careRows(true);
  const live = all.filter((r) => !r.task.archivedAt);
  const attention = live.filter((r) => r.state === 'overdue' || r.state === 'today');
  const soon = live.filter((r) => r.state === 'upcoming' && r.delta <= 7);
  const later = live.filter((r) => r.state === 'upcoming' && r.delta > 7);
  const paused = live.filter((r) => r.state === 'paused');
  const archived = all.filter((r) => r.task.archivedAt);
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
    ${archived.length ? `<div class="care-group"><h2>Archived</h2>${archived.map(careRowHTML).join('')}</div>` : ''}

    ${!pigs.length ? `<p class="notice">Add a pig and the per-pig defaults (vitamin C, nail trim) will appear here.</p>` : ''}
    <p class="notice">Tap a task to edit it: frequency, which pigs it follows, pause, archive. The <b>⋯</b> menu logs a different day, skips one turn or undoes the last tick.</p>`;
}
