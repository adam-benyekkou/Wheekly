/* Wheekly — views/home.js
   "What do I do right now?" answered by the screen itself: the headline is the
   next care task, the button under it is the gesture, and everything else —
   the other tasks, the herd, a weight note — sits behind it in hairlines. */
import { db, getPigs, careRows, recentWeightsByPig } from '../db.js';
import { esc } from '../text.js';
import { icon, pigAvatar, faceSvg } from '../ui.js';
import {
  weightSummary, weightDropAlert, fmtGrams, fmtDate, fmtShort, daysBetween, todayISO,
  groupCareRows, nextCareGroup, attentionGroups, careLabel, taskTitle,
  appointmentsForToday, appointmentWhen, doseActive, doseProgress,
} from '../model.js';
import { t } from '../i18n/index.js';
import { everyText, careGroupHTML } from './care.js';
import { calmTodayCard } from '../empty-state.js';

const WEIGH_AFTER_DAYS = 7;
/* A backup is suggested every 30 days — a rhythm, not a reproach. Snoozing
   hides both lines for two weeks instead of asking again on every visit. */
const BACKUP_AFTER_DAYS = 30;
const BACKUP_SNOOZE_DAYS = 14;

export function lastExportISO() {
  try { return localStorage.getItem('wheekly.lastExport') || ''; } catch { return ''; }
}

export function backupSnoozed() {
  try {
    const until = localStorage.getItem('wheekly.backupSnooze') || '';
    if (!until) return false;
    return daysBetween(String(until).slice(0, 10), todayISO()) < BACKUP_SNOOZE_DAYS;
  } catch { return false; }
}

/** How many days since the last backup (or since the first pig was added). */
export function daysSinceBackup(pigs = []) {
  const last = lastExportISO();
  const since = last ? String(last).slice(0, 10) : (pigs[0] ? String(pigs[0].createdAt).slice(0, 10) : todayISO());
  return daysBetween(since, todayISO());
}

export function backupDue(pigs = []) {
  return !!pigs.length && !backupSnoozed() && daysSinceBackup(pigs) >= BACKUP_AFTER_DAYS;
}

function backupNudge(pigs) {
  if (!backupDue(pigs)) return '';
  const last = lastExportISO();
  const days = daysSinceBackup(pigs);
  return `<div class="card backup-nudge mt-26">
    <div class="card-row">
      <span class="empty-art" aria-hidden="true">${icon('download')}</span>
      <div class="grow">
        <b>${esc(last ? t('home.backup_last', { n: days }) : t('home.backup_never'))}</b>
        <p class="tiny muted mt-2">${esc(t('home.backup_body'))}</p>
      </div>
    </div>
    <div class="btn-row">
      <button class="btn ghost sm" data-action="export-package">${icon('download')} ${esc(t('home.export_backup'))}</button>
      <button class="btn ghost sm" data-action="snooze-backup">${esc(t('home.backup_later'))}</button>
    </div>
  </div>`;
}

/** Brand-new pigs: one hairline that leads to the first weigh-in. */
function firstWeighNudge(pigs) {
  const never = pigs.filter((p) => p._grams == null);
  if (!never.length || never.length !== pigs.length) return '';
  const pig = never[0];
  return `<div class="section first-weigh">
    <a class="row" href="#/weigh?pig=${esc(pig.id)}">
      <span class="grow"><b>${esc(t('home.first_weigh_title', { name: pig.name }))}</b>
        <span class="meta">${esc(t('home.first_weigh_body'))}</span></span>
      <span class="check-btn" aria-hidden="true">${icon('scale')}</span>
    </a>
  </div>`;
}

/** Who a care group is still for, and how often — one meta line. */
function groupMeta(group) {
  const names = group.shared
    ? ((group.due && group.due.length ? group.dueNames : group.pigNames).join(', '))
    : (group.rows[0] && group.rows[0].pigId == null ? t('care.household') : (group.rows[0] ? group.rows[0].pigName : ''));
  const concern = group.task.concernTitle ? ` · ${t('care.for_concern', { name: group.task.concernTitle })}` : '';
  return `${names} · ${everyText(group.task)}${concern}`;
}

/** One tap per pig, under the bulk button: the same gesture as the care list. */
function pigQuickDone(group) {
  return `<div class="hero-pigs">${group.due.map((row) => `<button class="btn ghost sm hero-pig" type="button"
      data-action="complete-care" data-task="${esc(group.task.id)}" data-pig="${esc(row.pigId || '')}"
      aria-label="${esc(t('care.done_for_one_aria', { name: taskTitle(group.task), who: row.pigName }))}">
      ${pigAvatar({ name: row.pigName, photo: row.pigPhoto }, 'xs')}<span class="hero-pig-name">${esc(row.pigName)}</span>${icon('check')}
    </button>`).join('')}</div>`;
}

function lastDoneOf(group) {
  const dates = (group.rows || []).map((r) => r.last && r.last.date).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

/** The one action Today opens on: a care task, or a weigh-in. */
function heroCare(group) {
  const title = taskTitle(group.task);
  const last = lastDoneOf(group);
  const late = group.state === 'overdue';
  const why = late
    ? `<p class="next-why">${esc(last ? t('home.next_last', { date: fmtShort(last).replace(/\.$/, '') }) : t('home.next_never'))} <span class="late">${esc(careLabel({ state: group.state, delta: group.delta }))}.</span></p>`
    : `<p class="next-why">${esc(last ? t('home.next_last', { date: fmtShort(last).replace(/\.$/, '') }) : t('home.next_never'))} ${esc(t('home.next_today'))}</p>`;
  const due = group.due || [];
  let action;
  if (!group.shared) {
    action = `<button class="btn block" type="button" data-action="complete-care" data-task="${esc(group.task.id)}" data-pig="${esc((group.rows[0] && group.rows[0].pigId) || '')}">${esc(t('home.done_one'))}</button>`;
  } else if (due.length <= 1) {
    /* One pig left: the bulk gesture and the single one are the same tap. */
    action = `<button class="btn block" type="button" data-action="complete-care" data-task="${esc(group.task.id)}" data-pig="${esc((due[0] && due[0].pigId) || '')}">${esc(t('home.done_one'))}</button>`;
  } else {
    action = `<button class="btn block" type="button" data-action="complete-care-group" data-task="${esc(group.task.id)}">${esc(t('home.done_all'))}</button>
      <p class="tiny muted hero-one-line">${esc(t('home.done_for_one'))}</p>
      ${pigQuickDone(group)}`;
  }
  return `<h1 class="next-title">${esc(title)}</h1>
    <p class="next-meta">${esc(groupMeta(group))}</p>
    ${why}
    <div class="next-action">${action}</div>
    <div class="next-under"><a class="link-plain" href="#/care">${esc(t('home.one_at_a_time'))}</a></div>`;
}

function heroWeigh(pig, days, never) {
  const meta = never ? t('home.no_weigh') : t('home.last_weighed', { n: days });
  return `<h1 class="next-title">${esc(t('home.weigh_hero', { name: pig.name }))}</h1>
    <p class="next-meta">${esc(meta)}</p>
    <div class="next-action"><a class="btn block" href="#/weigh?pig=${esc(pig.id)}">${esc(t('pig.weigh'))}</a></div>`;
}

/** A hairline "Then" row: the whole line opens the task, the circle ticks it.
    A task shared by several pigs uses the care screen's own fold-out block,
    so one pig can be ticked from Today and the line keeps only the rest. */
function thenRowCare(group) {
  if (group.shared) return careGroupHTML(group, { compact: true });
  const title = taskTitle(group.task);
  const state = careLabel({ state: group.state, delta: group.delta });
  const cls = group.state === 'overdue' ? 'late' : 'now';
  const main = `<button class="care-main" type="button" data-action="edit-task" data-task="${esc(group.task.id)}" aria-label="${esc(t('care.open_aria', { name: title }))}">
        <span class="grow"><b>${esc(title)}</b><span class="meta">${esc(groupMeta(group))}</span><span class="meta ${cls}">${esc(state)}</span></span>
      </button>
      <button class="check-btn" type="button" data-action="complete-care" data-task="${esc(group.task.id)}" data-pig="${esc((group.rows[0] && group.rows[0].pigId) || '')}" aria-label="${esc(t('care.mark_done_aria', { name: title }))}">${icon('check')}</button>`;
  return `<div class="row">${main}</div>`;
}

/** A planned vet visit for today or tomorrow: a line, never a badge. */
function thenRowAppointment(appointment, pig) {
  const who = pig ? `${pig.name} · ` : '';
  return `<a class="row" href="#/vet">
    <span class="grow"><b>${esc(t('appt.heading'))} · ${esc(appointment.title)}</b>
      <span class="meta">${esc(who + (appointmentWhen(appointment) || ''))}</span></span>
  </a>`;
}

/**
 * A running multi-dose course with its reminder on: the counter and one tap
 * per dose. No hour, no nudge about a dose that was not taken.
 */
function thenRowDose(treatment, progress) {
  return `<div class="row dose-home">
    <span class="grow"><b>${esc(treatment.name)}</b><span class="meta">${esc(progress.label)}</span></span>
    <button class="check-btn" type="button" data-action="dose-add" data-treatment="${esc(treatment.id)}" aria-label="${esc(t('dose.aria_add', { name: treatment.name }))}">${icon('pill')}</button>
    ${progress.done ? `<button class="btn ghost sm" type="button" data-action="dose-undo" data-treatment="${esc(treatment.id)}" aria-label="${esc(t('dose.aria_undo', { name: treatment.name }))}">${esc(t('dose.undo'))}</button>` : ''}
  </div>`;
}

function thenRowWeigh(pig, days, never) {
  return `<a class="row" href="#/weigh?pig=${esc(pig.id)}">
    <span class="grow"><b>${esc(t('home.weigh_hero', { name: pig.name }))}</b>
      <span class="meta">${esc(never ? t('home.no_weigh') : t('home.last_weighed', { n: days }))}</span></span>
    <span class="check-btn" aria-hidden="true">${icon('scale')}</span>
  </a>`;
}

function pigCard(pig) {
  /* No weight yet: the card says nothing rather than a dash, like the list. */
  const grams = pig._grams ? `${fmtGrams(pig._grams)} g` : '';
  const delta = pig._delta;
  const deltaLine = delta == null || delta === 0
    ? ''
    : `<span class="delta-line${delta < 0 ? ' down' : ''}">${delta < 0 ? '−' : '+'}${fmtGrams(Math.abs(delta))} g</span>`;
  /* The full name always travels with the card (title + aria-label) so a
     wrapped or narrow card never hides who it is. */
  return `<a class="pig-card" href="#/pig/${esc(pig.id)}" title="${esc(pig.name)}" aria-label="${esc(pig.name)}">
    ${pigAvatar(pig, 'md')}
    <span class="pig-text"><b class="pig-name">${esc(pig.name)}</b>${grams ? `<span class="grams">${esc(grams)}</span>` : ''}${deltaLine}</span>
  </a>`;
}

export async function viewHome() {
  const pigs = await getPigs();

  if (!pigs.length) {
    return `<h1>${esc(t('home.start_title'))}</h1>
    <div class="card start-card mt-16">
      ${faceSvg('start-face')}
      <p class="muted">${esc(t('home.start_body'))}</p>
      <button class="btn block" data-action="open-pig-form">${icon('plus')} ${esc(t('home.add_first_pig'))}</button>
      <p class="tiny muted center mt-10"><button class="link-plain" type="button" data-action="pick-import">${esc(t('home.restore'))}</button></p>
      <p class="tiny muted center mt-14">${esc(t('home.start_foot'))}</p>
    </div>`;
  }

  const today = todayISO();
  const [rows, appointments, treatments, byPig] = await Promise.all([
    careRows(), db.all('appointments'), db.all('treatments'), recentWeightsByPig(),
  ]);
  const groups = groupCareRows(rows.filter((r) => !r.task.archivedAt));
  const attention = attentionGroups(groups);
  const heroCareGroup = nextCareGroup(groups);

  const alerts = [];
  const weighDue = [];
  for (const pig of pigs) {
    const pts = byPig.get(pig.id) || [];
    const alert = weightDropAlert(pts);
    if (alert) alerts.push({ pig, alert });
    const sum = weightSummary(pts);
    const since = sum.latest ? sum.latest.at : String(pig.createdAt).slice(0, 10);
    const days = daysBetween(since, todayISO());
    pig._lastAt = sum.latest ? sum.latest.at : null;
    pig._grams = sum.latest ? sum.latest.grams : null;
    pig._delta = sum.delta;
    if (days >= WEIGH_AFTER_DAYS) weighDue.push({ pig, days, never: !sum.latest });
  }
  weighDue.sort((a, b) => b.days - a.days);

  /* The headline: care first, then a due weigh-in, then calm. */
  const heroIsCare = !!heroCareGroup;
  const heroWeighPig = !heroIsCare && weighDue.length ? weighDue[0] : null;
  const hero = heroIsCare
    ? heroCare(heroCareGroup)
    : heroWeighPig
      ? heroWeigh(heroWeighPig.pig, heroWeighPig.days, heroWeighPig.never)
      : '';

  /* "Then": everything else that is due, three rows at most. */
  const thenCare = attention.filter((g) => g !== heroCareGroup);
  const thenWeigh = weighDue.filter((w) => !heroWeighPig || w.pig.id !== heroWeighPig.pig.id);
  const pigById = new Map(pigs.map((p) => [p.id, p]));
  const planned = appointmentsForToday(appointments, today).filter((a) => pigById.has(a.pigId));
  /* Only a reminded, running multi-dose course appears: the log stays quiet. */
  const doses = treatments
    .filter((x) => x && x.remind && pigById.has(x.pigId) && doseActive(x, today))
    .map((x) => ({ treatment: x, progress: doseProgress(x, today) }))
    .filter((x) => x.progress && x.progress.total > 1);
  const thenItems = [
    ...planned.map((a) => thenRowAppointment(a, pigById.get(a.pigId))),
    ...doses.map((d) => thenRowDose(d.treatment, d.progress)),
    ...thenCare.map((g) => thenRowCare(g)),
    ...thenWeigh.map((w) => thenRowWeigh(w.pig, w.days, w.never)),
  ];
  const shownThen = thenItems.slice(0, 3);
  const hidden = thenItems.length - shownThen.length;


  /* When nobody has a weigh-in yet, the first-weigh line is the calm message:
     two "nothing to do" cards under each other read like filler. */
  const emptyCalm = !hero && !thenItems.length && pigs.some((p) => p._grams != null);

  return `${hero}

  ${alerts.map(({ pig, alert }) => {
    const tail = t('alert.compact_tail', { date: fmtShort(alert.from.at) }).replace(/\.\s*\.$/, '.');
    return `<p class="alert-note">${esc(t('alert.compact_name', { name: pig.name, grams: fmtGrams(alert.delta) }))}${esc(tail)} <a class="alert-link" href="#/pig/${esc(pig.id)}?tab=weight">${esc(t('home.alert_link'))}</a></p>`;
  }).join('')}

  ${firstWeighNudge(pigs)}

  ${emptyCalm ? calmTodayCard(icon('leaf')) : ''}

  ${shownThen.length ? `<div class="section">
    <div class="section-head"><h2>${esc(t('home.then'))}</h2><a href="#/care">${esc(t('home.all_care'))}</a></div>
    <div class="rows">${shownThen.join('')}</div>
    ${hidden > 0 ? `<p class="more-line tiny muted">${esc(t('home.more_in_care', { n: hidden }))}</p>` : ''}
  </div>` : ''}

  <div class="section">
    <div class="section-head"><h2>${esc(t('home.herd'))}</h2><a href="#/pigs">${esc(t('home.manage'))}</a></div>
    <div class="herd">
      ${pigs.map(pigCard).join('')}
      <a class="pig-card add-chip" href="#/pigs" data-action="open-pig-form"><span class="avatar" aria-hidden="true">+</span><span>${esc(t('home.add_pig'))}</span></a>
    </div>
  </div>

  ${backupNudge(pigs)}`;
}
