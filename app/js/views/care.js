/* Wheekly — views/care.js
   A per-pig task shared by several pigs is one line ("Vitamine C · Choupi,
   Pico, Mochi"); the chevron opens the individual rows. Household and
   single-pig tasks stay plain rows. */
import { careRows, getPigs } from '../db.js';
import { esc } from '../text.js';
import { icon, emit, pigAvatar } from '../ui.js';
import { careLabel, everyLabel, fmtShort, groupCareRows, taskEvery, taskTitle, todayISO } from '../model.js';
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

/* A pig ticked today keeps its next date, but says so first: the check shows
   somewhere, and the line is never read as "still to do". */
function doneTodayHTML(row, today) {
  return row.last && String(row.last.date) === String(today)
    ? `<span class="done-today">${esc(t('care.done_today'))}</span>`
    : '';
}

function statusHTML(row, opts = {}) {
  const archived = row.task.archivedAt;
  return archived || row.state === 'paused'
    ? carePill(row)
    : `${doneTodayHTML(row, opts.today)}<span class="due-line ${row.state}">${esc(careLabel(row))}</span>`;
}

export function careRowHTML(row, opts = {}) {
  const compact = !!opts.compact;
  const today = opts.today || todayISO();
  const showLast = opts.showLast === true;
  const isHouse = row.pigId == null;
  const title = taskTitle(row.task);
  const concern = row.task.concernTitle ? ` · ${t('care.for_concern', { name: row.task.concernTitle })}` : '';
  const meta = (isHouse
    ? `${t('care.household')} · ${everyText(row.task)}`
    : `${row.pigName} · ${everyText(row.task)}`) + concern;
  /* A per-pig row speaks for one Chon: their face sits in the icon slot, the
     task's own icon rides on its shoulder so the category is still readable. */
  const mark = row.pigId
    ? `<span class="care-av">${pigAvatar({ name: row.pigName, photo: row.pigPhoto }, 'xs', { cls: 'care-av-face' })}<span class="care-av-badge" aria-hidden="true">${icon(row.task.icon || 'heart')}</span></span>`
    : `<span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>`;
  return `<div class="care-row ${row.state === 'overdue' && !row.task.archivedAt ? 'overdue' : ''}" data-row="${esc(row.task.id)}:${esc(row.pigId || '')}">
    <button type="button" class="care-main" data-action="edit-task" data-task="${esc(row.task.id)}" aria-label="${esc(t('care.open_aria', { name: title }))}">
      ${mark}
      <span class="grow">
        <b>${esc(title)}</b>
        <span class="meta">${esc(meta)}</span>
        ${statusHTML(row, { today })}${showLast && row.last ? `<span class="tiny muted">${esc(t('care.last_done_short', { date: fmtShort(row.last.date) }))}</span>` : ''}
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
  const due = group.due || [];
  /* A line that is due speaks only about the pigs still to do: the ones ticked
     today keep their own log and their own next date, and are named once,
     folded, instead of being proposed again. */
  const pending = due.length ? due : group.rows;
  const names = (due.length ? group.dueNames : group.pigNames).join(', ');
  const doneToday = group.doneToday || [];
  const faces = pending.slice(0, 3).map((r) => pigAvatar({ name: r.pigName, photo: r.pigPhoto }, 'xs')).join('');
  const extra = pending.length > 3 ? `<span class="avatar xs more" aria-hidden="true">+${pending.length - 3}</span>` : '';
  const id = `care-kids-${esc(task.id)}`;
  return `<div class="care-block" data-group-block="${esc(task.id)}" data-compact="${opts.compact ? '1' : '0'}">
    <div class="care-row care-group-row ${group.state === 'overdue' ? 'overdue' : ''}">
      <div class="care-body">
        <button type="button" class="care-main" data-action="toggle-care-group" data-task="${esc(task.id)}"
          aria-expanded="false" aria-controls="${id}" aria-label="${esc(t('care.show_pigs_aria', { name: title }))}">
          <span class="care-icon" aria-hidden="true">${icon(task.icon || 'heart')}</span>
          <span class="grow">
            <b>${esc(title)}</b>
            <span class="meta care-names"><span class="avatar-stack" aria-hidden="true">${faces}${extra}</span>${esc(`${names} · ${everyText(task)}`)}${task.concernTitle ? ` · ${esc(t('care.for_concern', { name: task.concernTitle }))}` : ''}</span>
            <span class="due-line ${group.state}">${esc(label)}</span>
          </span>
          <span class="care-chevron group-chevron" aria-hidden="true">${icon('chevron')}</span>
        </button>
        ${due.length ? `<button class="btn soft sm group-done" type="button" data-action="complete-care-group" data-task="${esc(task.id)}" aria-label="${esc(t('care.done_for_all_aria', { name: title, names }))}">${esc(t('care.done_for_all'))}</button>` : ''}
      </div>
    </div>
    <div class="care-children" id="${id}" hidden data-lazy="1"></div>
  </div>`;
}

/**
 * The rows hidden under a folded group. They are built only when the group is
 * opened: rendering 10 tasks × 50 Chons up front meant 500 lines in the DOM of
 * a screen that shows 10. Same markup, same order as before.
 */
export function careGroupChildrenHTML(group, opts = {}) {
  if (!group) return '';
  const due = group.due || [];
  const pending = due.length ? due : group.rows;
  const doneToday = group.doneToday || [];
  return `${pending.map((row) => careRowHTML(row, opts)).join('')}
    ${doneToday.length ? `<p class="care-done-note tiny muted">${esc(t('care.done_today_names', { names: doneToday.map((r) => r.pigName).sort((a, b) => a.localeCompare(b)).join(', ') }))}</p>` : ''}`;
}

/** Open/close one folded group, rendering its children the first time only. */
export async function toggleCareGroup(block, button) {
  const kids = block && block.querySelector('.care-children');
  if (!kids) return;
  if (!kids.dataset.rendered) {
    const taskId = block.dataset.groupBlock;
    const groups = await currentGroups();
    const group = groups.find((g) => g.task.id === taskId);
    /* Keep the parent's variant: Home folds compact rows, Care full ones. */
    kids.innerHTML = careGroupChildrenHTML(group, { compact: block.dataset.compact === '1' });
    kids.dataset.rendered = '1';
  }
  const open = kids.hidden;
  kids.hidden = !open;
  block.classList.toggle('open', open);
  if (button) button.setAttribute('aria-expanded', String(open));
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
     headline itself, so the whole view is rebuilt instead of patching a row.
     `data-route` is set by the router, so a folded group on the home screen
     never blocks the refresh of the hero above it. */
  const view = document.getElementById('view');
  if ((view && view.dataset.route === 'home') || (!document.getElementById('care-todo')
    && !document.querySelector('[data-group-block]') && document.querySelector('#view .next-title'))) {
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
