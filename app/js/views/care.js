/* Wheekly — views/care.js
   A per-pig task shared by several pigs is one line ("Vitamine C · Choupi,
   Pico, Mochi"); the chevron opens the individual rows. Household and
   single-pig tasks stay plain rows. */
import { careRows, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, emit } from '../ui.js';
import { careLabel, everyLabel, fmtShort, groupCareRows, taskEvery, taskTitle } from '../model.js';
import { t } from '../i18n/index.js';

export function carePill(row) {
  if (row.task && row.task.archivedAt) return `<span class="pill">${esc(t('care.pill.archived'))}</span>`;
  if (row.state === 'paused') return `<span class="pill">${esc(t('care.pill.paused'))}</span>`;
  if (row.state === 'overdue') return `<span class="pill over">${esc(t('care.pill.overdue'))}</span>`;
  if (row.state === 'today') return `<span class="pill due">${esc(t('care.pill.today'))}</span>`;
  if (row.delta <= 3) return `<span class="pill soon">${esc(t('care.pill.soon'))}</span>`;
  return `<span class="pill">${esc(t('care.pill.later'))}</span>`;
}

/** "tous les jours", "toutes les 4 semaines" — one label, no doubled "every". */
export function everyText(task) {
  return everyLabel(taskEvery(task));
}

function statusHTML(row, opts = {}) {
  const archived = row.task.archivedAt;
  return archived || row.state === 'paused'
    ? carePill(row)
    : `<span class="due-line ${row.state}">${esc(careLabel(row))}</span>`;
}

export function careRowHTML(row, opts = {}) {
  const compact = !!opts.compact;
  const showLast = opts.showLast === true;
  const isHouse = row.pigId == null;
  const title = taskTitle(row.task);
  const meta = isHouse
    ? `${t('care.household')} · ${everyText(row.task)}`
    : `${row.pigName} · ${everyText(row.task)}`;
  return `<div class="care-row ${row.state === 'overdue' && !row.task.archivedAt ? 'overdue' : ''}" data-row="${esc(row.task.id)}:${esc(row.pigId || '')}">
    <button type="button" class="care-main" data-action="edit-task" data-task="${esc(row.task.id)}" aria-label="${esc(t('care.open_aria', { name: title }))}">
      <span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>
      <span class="grow">
        <b>${esc(title)}</b>
        <span class="meta">${esc(meta)}</span>
        ${statusHTML(row)}${showLast && row.last ? `<span class="tiny muted">${esc(t('care.last_done_short', { date: fmtShort(row.last.date) }))}</span>` : ''}
      </span>
    </button>
    <button class="check-btn" type="button" data-action="complete-care" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="${esc(t('care.mark_done_aria', { name: title }))}" title="${esc(t('care.mark_done_title'))}">${icon('check')}</button>
    ${compact ? '' : `<button class="more-btn" type="button" aria-haspopup="dialog" data-action="care-menu" data-task="${esc(row.task.id)}" data-pig="${esc(row.pigId || '')}" aria-label="${esc(t('care.more_aria', { name: title }))}">${icon('more')}</button>`}
  </div>`;
}

/**
 * One line for a shared per-pig task: names, aggregate status ("12 jours de
 * retard" if any pig is that late), "Tout fait" for the pigs still due, and a
 * chevron that unfolds the individual rows.
 */
export function careGroupHTML(group, opts = {}) {
  if (!group || !group.shared) return group && group.rows[0] ? careRowHTML(group.rows[0], opts) : '';
  const task = group.task;
  const title = taskTitle(task);
  const label = careLabel({ state: group.state, delta: group.delta });
  const names = group.pigNames.join(', ');
  const due = group.due || [];
  const id = `care-kids-${esc(task.id)}`;
  return `<div class="care-block" data-group-block="${esc(task.id)}">
    <div class="care-row care-group-row ${group.state === 'overdue' ? 'overdue' : ''}">
      <span class="care-icon" aria-hidden="true">${icon(task.icon || 'heart')}</span>
      <div class="care-body">
        <button type="button" class="care-main" data-action="toggle-care-group" data-task="${esc(task.id)}"
          aria-expanded="false" aria-controls="${id}" aria-label="${esc(t('care.show_pigs_aria', { name: title }))}">
          <span class="grow">
            <b>${esc(title)}</b>
            <span class="meta care-names">${esc(`${names} · ${everyText(task)}`)}</span>
            <span class="due-line ${group.state}">${esc(label)}</span>
          </span>
          <span class="care-chevron group-chevron" aria-hidden="true">${icon('chevron')}</span>
        </button>
        ${due.length ? `<button class="btn soft sm group-done" type="button" data-action="complete-care-group" data-task="${esc(task.id)}" aria-label="${esc(t('care.done_for_all_aria', { name: title, names }))}">${esc(t('care.done_for_all'))}</button>` : ''}
      </div>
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
const EMPTY_TODO = () => `<div class="empty calm-empty"><span class="empty-art">${icon('leaf')}</span>${esc(t('care.empty_todo'))}</div>`;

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
  /* Today is composed around the next action: a check there changes the
     headline itself, so the whole view is rebuilt instead of patching a row. */
  if (!document.getElementById('care-todo') && !document.querySelector('[data-group-block]')
    && document.querySelector('#view .next-title')) {
    emit('wheekly:refresh');
    return;
  }
  const groups = await currentGroups();
  const todoBox = document.getElementById('care-todo');
  const upcomingBox = document.getElementById('care-upcoming');
  if (todoBox) {
    const split = splitCareGroups(groups.filter((g) => !g.task.archivedAt));
    const y = window.scrollY;
    todoBox.innerHTML = split.attention.length ? split.attention.map((g) => careGroupHTML(g)).join('') : EMPTY_TODO();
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

  return `<div class="page-head">
      <div><h1>${esc(t('care.title'))}</h1><p>${esc(t('care.sub'))}</p></div>
      <button class="icon-btn add-btn" type="button" data-action="open-task-form" aria-label="${esc(t('care.new'))}">${icon('plus')}</button>
    </div>

    ${group(esc(t('care.todo')), split.attention, EMPTY_TODO(), 'care-todo', '', true)}
    ${group(esc(t('care.upcoming')), split.upcoming, '', 'care-upcoming', 'care-upcoming-head')}
    ${split.paused.length ? group(esc(t('care.paused')), split.paused) : ''}
    ${split.archived.length ? group(esc(t('care.archived')), split.archived) : ''}

    ${!pigs.length ? `<p class="notice">${esc(t('care.add_pig_notice'))}</p>` : ''}`;
}
