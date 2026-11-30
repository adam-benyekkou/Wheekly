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

export function careRowHTML(row, opts = {}) {
  const compact = !!opts.compact;
  const showLast = opts.showLast === true;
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
        ${status}${showLast && row.last ? `<span class="tiny muted"> · last ${esc(fmtShort(row.last.date))}</span>` : ''}
      </span>
      <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
    </button>
    <button class="check-btn" type="button" data-action="complete-care" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="Mark ${esc(row.task.name)} done today" title="Mark done today">${icon('check')}</button>
    ${compact ? '' : `<button class="more-btn" type="button" aria-haspopup="dialog" data-action="care-menu" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="More options for ${esc(row.task.name)}">${icon('more')}</button>`}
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
  const upcoming = live.filter((r) => r.state === 'upcoming');
  const paused = live.filter((r) => r.state === 'paused');
  const archived = all.filter((r) => r.task.archivedAt);
  const pigs = await getPigs();
  const group = (label, rows, emptyHtml) => `<div class="care-group">
      <h2>${label}${rows.length ? ` <span class="group-count">${rows.length}</span>` : ''}</h2>
      ${rows.length ? rows.map(careRowHTML).join('') : emptyHtml || ''}
    </div>`;

  return `${pageHead('Little routines', 'Care', 'Due and overdue, at a glance. No push notifications — just a list when you open it.')}
    <div class="btn-row care-new"><button class="btn ghost block" data-action="open-task-form">${icon('plus')} New care task</button></div>

    ${group('To do', attention, `<div class="empty calm-empty"><span class="empty-art">${icon('leaf')}</span>All clear today. Nothing is due.</div>`)}
    ${upcoming.length ? group('Coming up', upcoming) : ''}
    ${paused.length ? group('Paused', paused) : ''}
    ${archived.length ? group('Archived', archived) : ''}

    ${!pigs.length ? `<p class="notice">Add a pig and the per-pig defaults (vitamin C, nail trim) will appear here.</p>` : ''}
    <p class="notice">Tap a task to edit it: frequency, which pigs it follows, pause, archive. The <b>⋯</b> menu logs a different day, skips one turn or undoes the last tick.</p>`;
}
