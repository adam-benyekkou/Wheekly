/* Wheekly — views/care.js
   A per-pig task shared by several pigs is one line ("Vitamin C · Choupi,
   Pico, Mochi"); the chevron opens the individual rows. Household and
   single-pig tasks stay plain rows. */
import { careRows, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, pageHead } from '../ui.js';
import { careLabel, everyLabel, fmtShort, groupCareRows, taskEvery } from '../model.js';

export function carePill(row) {
  if (row.task && row.task.archivedAt) return '<span class="pill">Archived</span>';
  if (row.state === 'paused') return '<span class="pill">Paused</span>';
  if (row.state === 'overdue') return '<span class="pill over">Late</span>';
  if (row.state === 'today') return '<span class="pill due">Due today</span>';
  if (row.delta <= 3) return '<span class="pill soon">Soon</span>';
  return '<span class="pill">Later</span>';
}

/** "every day", "every 4 weeks" — one label, no doubled "every". */
export function everyText(task) {
  return everyLabel(taskEvery(task));
}

function statusHTML(row, opts = {}) {
  const archived = row.task.archivedAt;
  return archived || row.state === 'paused'
    ? carePill(row)
    : `<span class="due-line ${row.state}">${careLabel(row)}</span>`;
}

export function careRowHTML(row, opts = {}) {
  const compact = !!opts.compact;
  const showLast = opts.showLast === true;
  const isHouse = row.pigId == null;
  const meta = isHouse
    ? `Household · ${everyText(row.task)}`
    : `${esc(row.pigName)} · ${everyText(row.task)}`;
  return `<div class="care-row ${row.state === 'overdue' && !row.task.archivedAt ? 'overdue' : ''}" data-row="${esc(row.task.id)}:${esc(row.pigId || '')}">
    <button type="button" class="care-main" data-action="edit-task" data-task="${esc(row.task.id)}" aria-label="Open ${esc(row.task.name)}">
      <span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>
      <span class="grow">
        <b>${esc(row.task.name)}</b>
        <span class="meta">${meta}</span>
        ${statusHTML(row)}${showLast && row.last ? `<span class="tiny muted"> · last ${esc(fmtShort(row.last.date))}</span>` : ''}
      </span>
      <span class="care-chevron" aria-hidden="true">${icon('chevron')}</span>
    </button>
    <button class="check-btn" type="button" data-action="complete-care" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="Mark ${esc(row.task.name)} done today" title="Mark done today">${icon('check')}</button>
    ${compact ? '' : `<button class="more-btn" type="button" aria-haspopup="dialog" data-action="care-menu" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="More options for ${esc(row.task.name)}">${icon('more')}</button>`}
  </div>`;
}

/**
 * One line for a shared per-pig task: names, aggregate status ("12 days late"
 * if any pig is that late), "Done for all" for the pigs still due, and a
 * chevron that unfolds the individual rows.
 */
export function careGroupHTML(group, opts = {}) {
  if (!group || !group.shared) return group && group.rows[0] ? careRowHTML(group.rows[0], opts) : '';
  const task = group.task;
  const label = careLabel({ state: group.state, delta: group.delta });
  const names = group.pigNames.join(', ');
  const due = group.due || [];
  const id = `care-kids-${esc(task.id)}`;
  return `<div class="care-block" data-group-block="${esc(task.id)}">
    <div class="care-row care-group-row ${group.state === 'overdue' ? 'overdue' : ''}">
      <button type="button" class="care-main" data-action="toggle-care-group" data-task="${esc(task.id)}"
        aria-expanded="false" aria-controls="${id}" aria-label="Show each pig for ${esc(task.name)}">
        <span class="grow">
          <b>${esc(task.name)}</b>
          <span class="meta care-names">${esc(names)}</span>
          <span class="due-line ${group.state}">${label}</span>
        </span>
        <span class="care-chevron group-chevron" aria-hidden="true">${icon('chevron')}</span>
      </button>
      ${due.length ? `<button class="btn sm soft group-done" type="button" data-action="complete-care-group" data-task="${esc(task.id)}" aria-label="Mark ${esc(task.name)} done for ${esc(names)}">Done for all</button>` : ''}
    </div>
    <div class="care-children" id="${id}" hidden>
      ${group.rows.map((row) => careRowHTML(row, opts)).join('')}
    </div>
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

/* ------------------------------------------------------------------ */
/* sections + in-place refresh                                         */
/* ------------------------------------------------------------------ */
const EMPTY_TODO = `<div class="empty calm-empty"><span class="empty-art">${icon('leaf')}</span>All clear today. Nothing is due.</div>`;

export function splitCareGroups(groups) {
  return {
    attention: groups.filter((g) => g.state === 'overdue' || g.state === 'today'),
    upcoming: groups.filter((g) => g.state === 'upcoming'),
    paused: groups.filter((g) => g.state === 'paused'),
    archived: groups.filter((g) => g.task.archivedAt),
  };
}

async function currentGroups() {
  const all = await careRows(true);
  return groupCareRows(all);
}

/**
 * Recompute the care surfaces after a write, in place: the Care screen
 * rebuilds its two lists (scroll position kept), the home screen replaces
 * the group block that was tapped.
 */
export async function refreshCare(taskId) {
  const groups = await currentGroups();
  const todoBox = document.getElementById('care-todo');
  const upcomingBox = document.getElementById('care-upcoming');
  if (todoBox) {
    const split = splitCareGroups(groups.filter((g) => !g.task.archivedAt));
    const y = window.scrollY;
    todoBox.innerHTML = split.attention.length ? split.attention.map((g) => careGroupHTML(g)).join('') : EMPTY_TODO;
    if (upcomingBox) {
      upcomingBox.innerHTML = split.upcoming.length ? split.upcoming.map((g) => careGroupHTML(g)).join('') : '';
      upcomingBox.hidden = !split.upcoming.length;
      const head = document.getElementById('care-upcoming-head');
      if (head) head.hidden = !split.upcoming.length;
    }
    window.scrollTo(0, y);
    return;
  }
  const block = document.querySelector(`[data-group-block="${CSS.escape(taskId || '')}"]`);
  if (!block) return;
  const group = groups.find((g) => g.task.id === taskId);
  if (!group) return;
  const box = document.createElement('div');
  box.innerHTML = careGroupHTML(group, { compact: true, showLast: false });
  const next = box.firstElementChild;
  if (next) block.replaceWith(next);
}

export async function viewCare() {
  const all = await careRows(true);
  const groups = groupCareRows(all);
  const split = splitCareGroups(groups);
  const pigs = await getPigs();
  const group = (label, items, emptyHtml, id, headId, keepHead = false) => `<div class="care-group"${id ? ` id="${id}"` : ''}>
      <h2${headId ? ` id="${headId}"` : ''}${items.length || keepHead ? '' : ' hidden'}>${label}${items.length ? ` <span class="group-count">${items.length}</span>` : ''}</h2>
      ${items.length ? items.map((g) => careGroupHTML(g)).join('') : emptyHtml || ''}
    </div>`;

  return `${pageHead('Care', 'Due and overdue, at a glance.')}
    <div class="btn-row care-new"><button class="btn ghost block" data-action="open-task-form">${icon('plus')} New care task</button></div>

    ${group('To do', split.attention, EMPTY_TODO, 'care-todo', '', true)}
    ${group('Coming up', split.upcoming, '', 'care-upcoming', 'care-upcoming-head')}
    ${split.paused.length ? group('Paused', split.paused) : ''}
    ${split.archived.length ? group('Archived', split.archived) : ''}

    ${!pigs.length ? `<p class="notice">Add a pig and the per-pig defaults (vitamin C, nail trim) will appear here.</p>` : ''}
    <p class="notice">Tap a task to edit it: frequency, which pigs it follows, pause, archive. The <b>⋯</b> menu logs a different day, skips one turn or undoes the last tick.</p>`;
}
