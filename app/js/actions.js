/* Wheekly — actions.js
   Every write goes through here. Views stay read-only.
   Each public action is wrapped by `guarded`, so a failed IndexedDB write
   (quota, blocked transaction) always ends in one clear toast instead of a
   silent no-op. Labels are translated; the text a person typed is not. */
import { db, getPigs, STORES, careRowFor, careRows, defaultTasks, onDbWrite } from './db.js';
import { esc } from './text.js';
import { toast, openSheet, closeSheet, compressImage, emit, uid, confirmSheet, guarded, sheetHead, pigAvatar, hideToast, reportError } from './ui.js';
import { pigFormHTML, taskFormHTML, symptomFormHTML, checkinFormHTML, visitFormHTML, weightFormHTML, treatmentFormHTML, appointmentFormHTML, addVetoSheetHTML } from './forms.js';
import { todayISO, normalizeEvery, isValidISODate, isValidTime, isValidId, isValidFrequencyInput, taskEvery, everyLabel, fmtDate, fmtGrams, weightGuard, taskTitle, treatmentStatus, treatmentEnd, tasksForConcern, APPOINTMENT_LIMITS, addDose, removeDose, doseProgress, latestLog, changedFields } from './model.js';
import { renderWeighFeedback, renderWeighToday, refreshWeigh } from './views/weigh.js';
import { updateCareRowEl, refreshCare } from './views/care.js';
import { t } from './i18n/index.js';
import { getCalendarPrefs } from './prefs.js';
import { buildICS, calendarEvents, taskCalendarEvent, treatmentCalendarEvent, appointmentCalendarEvent, calendarFileName, countEvents } from './ics.js';

export const refresh = () => emit('wheekly:refresh');
const badge = () => emit('wheekly:badge');

/* ------------------------------------------------------------------ */
/* undo a deletion                                                     */
/* ------------------------------------------------------------------ */
/* A snapshot is taken before the write, then restored in ONE transaction:
   nothing comes back half-way. The offer lives ten seconds, and dies on the
   next write or on the next screen change. */
const UNDO_MS = 10000;
let pendingUndo = null;

export function cancelPendingUndo() {
  if (!pendingUndo) return false;
  clearTimeout(pendingUndo.timer);
  pendingUndo = null;
  return true;
}

/** A screen change after the deletion's own redraw drops the offer. */
export function undoOnNavigate() {
  if (pendingUndo && Date.now() - pendingUndo.at > 1000) {
    cancelPendingUndo();
    hideToast();
  }
}

function armUndo(stores, message) {
  cancelPendingUndo();
  const entry = { stores, at: Date.now(), timer: null };
  entry.timer = setTimeout(() => {
    if (pendingUndo === entry) { pendingUndo = null; hideToast(); }
  }, UNDO_MS);
  pendingUndo = entry;
  toast(message, { action: t('undo.label'), timeout: UNDO_MS, onAction: () => runPendingUndo() });
}

async function applyStores(stores) {
  const names = Object.keys(stores).filter((name) => stores[name] && stores[name].length);
  if (!names.length) return;
  await db.transaction(names, 'readwrite', (s) => {
    for (const name of names) for (const row of stores[name]) s[name].put(row);
  });
}

/** Restore the last deletion. False when expired, cancelled or failed. */
export async function runPendingUndo() {
  const entry = pendingUndo;
  if (!entry) return false;
  pendingUndo = null;
  clearTimeout(entry.timer);
  try {
    await applyStores(entry.stores);
  } catch (err) {
    reportError(err, t('error.generic'));
    return false;
  }
  toast(t('toast.undo_restored'));
  await refresh();
  badge();
  return true;
}

/* Any write after the deletion makes the offer stale. */
onDbWrite(() => { if (pendingUndo) cancelPendingUndo(); });

/* ------------------------------------------------------------------ */
/* field-level writes (two tabs, one record)                           */
/* ------------------------------------------------------------------ */
/**
 * Keep only the record fields whose form inputs this sheet actually changed.
 * `sources` maps a record key to the input names that feed it (`date` may come
 * from the `date` input *and* from the `noDate` tick). The snapshot is taken
 * in `openSheet`, so a field nobody touched is never written — the value
 * another tab stored for it survives. With no snapshot (old markup, a form
 * built outside a sheet) every field is written, as before.
 */
function onlyChanged(form, fd, fields, sources = {}) {
  if (!form.__initial) return fields;
  const moved = changedFields(form.__initial, [...fd.entries()]);
  const out = {};
  for (const key of Object.keys(fields)) {
    const deps = sources[key] || [key];
    if (deps.some((name) => moved.has(name))) out[key] = fields[key];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* pigs                                                                */
/* ------------------------------------------------------------------ */
export async function openPigForm(pigId = '') {
  const pig = pigId ? await db.get('pigs', pigId) : null;
  openSheet(pigFormHTML(pig), pig ? t('form.pig.edit_title') : t('form.pig.add_title'));
}

export async function savePig(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast(t('toast.pig_named')); return; }
    const btn = form.querySelector('[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
    const existing = id ? await db.get('pigs', id) : null;
    const file = form.querySelector('input[name=photo]').files[0];
    const photo = file ? await compressImage(file, 900, 0.84) : (existing ? existing.photo : null);
    const fields = {
      name,
      photo: photo || null,
      /* "Date inconnue" stores no date at all — never a made-up birthday. */
      birthdate: fd.get('birthUnknown') ? null : (isValidISODate(String(fd.get('birthdate') || '')) ? String(fd.get('birthdate')) : null),
      notes: String(fd.get('notes') || '').trim(),
    };
    if (existing) {
      /* Only the fields this sheet actually changed: another tab's rename
         (or note) made meanwhile is not overwritten by a stale form. */
      await db.patch('pigs', existing.id, {
        ...onlyChanged(form, fd, fields, { birthdate: ['birthdate', 'birthUnknown'] }),
        ...(file ? { photo: photo || null } : {}),
      });
    } else {
      const pig = { id: uid(), ...fields, createdAt: new Date().toISOString() };
      /* Pig + the three default tasks in one commit: never a Chon without
         its care rows. */
      const defaults = await defaultsToExtend(pig.id);
      await db.transaction(['pigs', 'tasks'], 'readwrite', (s) => {
        s.pigs.put(pig);
        defaults.forEach((task) => s.tasks.put(task));
      });
    }
    closeSheet(true);
    toast(existing ? t('toast.pig_updated', { name }) : t('toast.pig_saved', { name }));
    if (location.hash.startsWith('#/weigh')) await refreshWeigh();
    else await refresh();
  }, t('error.generic'));
}

/** Default tasks that must gain a newly created Chon, already rewritten. */
async function defaultsToExtend(pigId) {
  const tasks = await db.all('tasks');
  return tasks
    .filter((task) => task.isDefault && task.scope === 'pigs' && !task.archivedAt && !(task.pigIds || []).includes(pigId))
    .map((task) => ({ ...task, pigIds: [...(task.pigIds || []), pigId] }));
}

/** Everything read before deleting a Chon: counts first, one commit after. */
async function pigBasket(pigId) {
  const pig = await db.get('pigs', pigId);
  if (!pig) return null;
  const [weights, visits, symptoms, logs, treatments] = await Promise.all([
    db.byIndex('weights', 'pigId', pigId),
    db.byIndex('visits', 'pigId', pigId),
    db.byIndex('symptoms', 'pigId', pigId),
    db.byIndex('logs', 'pigId', pigId),
    db.byIndex('treatments', 'pigId', pigId),
  ]);
  const photos = [];
  for (const s of symptoms) photos.push(...await db.byIndex('photos', 'symptomId', s.id));
  return { pig, weights, visits, symptoms, photos, logs, treatments };
}

/**
 * Delete a Chon and everything that hangs off it in ONE transaction: its rows,
 * its appointments, and every link other records keep to it or to its
 * concerns (tasks, appointments). Nothing is left pointing at a gone row.
 */
export async function removePig(pigId, basket = null) {
  const data = basket || await pigBasket(pigId);
  if (!data) return null;
  const { pig, weights, visits, symptoms, photos, logs, treatments } = data;
  const now = new Date().toISOString();
  const deadConcerns = new Set(symptoms.map((s) => s.id));
  const allTasks = await db.all('tasks');
  const tasks = new Map();
  for (const task of allTasks) {
    if ((task.pigIds || []).includes(pigId)) tasks.set(task.id, task);
    else if (task.concernId && deadConcerns.has(task.concernId)) tasks.set(task.id, task);
  }
  const appointments = await db.all('appointments');
  const gone = appointments.filter((a) => a.pigId === pigId);
  const detached = appointments.filter((a) => a.pigId !== pigId && a.concernId && deadConcerns.has(a.concernId));
  /* Everything this write removes or rewrites, as it stands now: the undo
     puts these exact rows back, nothing else. */
  const snapshot = {
    pigs: [pig], weights, visits, symptoms, photos, logs, treatments,
    tasks: [...tasks.values()],
    appointments: [...gone, ...detached],
  };
  await db.transaction(['pigs', 'weights', 'visits', 'symptoms', 'photos', 'logs', 'tasks', 'treatments', 'appointments'], 'readwrite', (s) => {
    s.pigs.delete(pigId);
    weights.forEach((w) => s.weights.delete(w.id));
    visits.forEach((v) => s.visits.delete(v.id));
    symptoms.forEach((x) => s.symptoms.delete(x.id));
    photos.forEach((p) => s.photos.delete(p.id));
    logs.forEach((l) => s.logs.delete(l.id));
    treatments.forEach((x) => s.treatments.delete(x.id));
    gone.forEach((a) => s.appointments.delete(a.id));
    detached.forEach((a) => s.appointments.put({ ...a, concernId: null }));
    tasks.forEach((task) => {
      const next = { ...task, pigIds: (task.pigIds || []).filter((id) => id !== pigId) };
      /* A task that outlives the Chon keeps its history but not a dead link. */
      if (task.concernId && deadConcerns.has(task.concernId)) next.concernId = null;
      if ((task.pigIds || []).length && !next.pigIds.length) next.archivedAt = next.archivedAt || now;
      s.tasks.put(next);
    });
  });
  armUndo(snapshot, t('toast.pig_removed'));
  return pig;
}

export async function deletePig(pigId) {
  await guarded(async () => {
    const basket = await pigBasket(pigId);
    if (!basket) return;
    const { pig, weights, visits, symptoms, photos, logs } = basket;
    const ok = await confirmSheet({
      title: t('confirm.delete_pig_title', { name: pig.name }),
      body: `<div class="confirm-who">${pigAvatar(pig, 'sm')}<b>${esc(pig.name)}</b></div>
        <p>${esc(t('confirm.delete_pig_body'))}</p>
        <ul class="confirm-list">
          <li>${esc(t('confirm.weigh_count', { n: weights.length }))}</li>
          <li>${esc(t('confirm.visit_count', { n: visits.length }))}</li>
          <li>${esc(t('confirm.dossier_count', { n: symptoms.length }))} (${esc(t('confirm.photo_count', { n: photos.length }))})</li>
          <li>${esc(t('confirm.log_count', { n: logs.length }))}</li>
          <li>${esc(t(pig.photo ? 'confirm.profile_photo' : 'confirm.no_profile_photo'))}</li>
        </ul>
        <p class="tiny muted">${esc(t('confirm.pig_id_foot'))}</p>`,
      okLabel: t('confirm.delete_pig', { name: pig.name }),
      danger: true,
    });
    if (!ok) return;
    await removePig(pigId, basket);
    closeSheet(true);
    location.hash = '#/pigs';
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* care                                                                */
/* ------------------------------------------------------------------ */
export async function openTaskForm(taskId = '', pigId = '', concernId = '') {
  const [task, pigs, symptoms] = await Promise.all([
    taskId ? db.get('tasks', taskId) : null, getPigs(), db.all('symptoms'),
  ]);
  const lockedPig = !task && pigId ? pigs.find((p) => p.id === pigId) || null : null;
  /* Only open concerns are offered; the one already linked to the task stays
     visible even after it was resolved, so editing never drops it silently. */
  const concernsByPig = {};
  for (const s of symptoms) {
    if (s.status === 'resolved' && !(task && task.concernId === s.id)) continue;
    (concernsByPig[s.pigId] = concernsByPig[s.pigId] || []).push({ id: s.id, title: s.title, startDate: s.startDate || s.date || '' });
  }
  for (const list of Object.values(concernsByPig)) {
    list.sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
  }
  openSheet(taskFormHTML(task, pigs, lockedPig, { concernId, concernsByPig }), task ? taskTitle(task) : t('form.task.new_title'));
}

export async function saveTask(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast(t('toast.task_named')); return; }
    const existing = id ? await db.get('tasks', id) : null;
    const scope = fd.get('scope') === 'household' ? 'household' : 'pigs';
    const pigs = await getPigs();
    const picked = fd.getAll('pigIds').map(String).filter(isValidId);
    const pigIds = scope === 'household' ? [] : (picked.length ? picked : pigs.map((p) => p.id));
    if (scope === 'pigs' && pigs.length && !pigIds.length) { toast(t('toast.pick_pig')); return; }
    /* Optional concern link: kept only when it points at a real concern of one
       of the task's own Chons. Old tasks simply have no field at all. */
    const concernField = form.querySelector('input[name=concernId]');
    let concernId = existing && isValidId(existing.concernId) ? existing.concernId : null;
    if (concernField) {
      concernId = null;
      const raw = String((form.querySelector('input[name=concernId]:checked') || {}).value || '');
      if (isValidId(raw)) {
        const concern = await db.get('symptoms', raw);
        if (concern && pigIds.includes(concern.pigId)) concernId = raw;
      }
    }
    /* Free frequency: a whole number of days, weeks or months, 1 to 365. */
    const rawN = String(fd.get('n') || '').trim();
    if (!isValidFrequencyInput(rawN)) {
      toast(t('form.task.freq_error'));
      const nInput = form.querySelector('input[name=n]');
      if (nInput) { nInput.focus(); if (nInput.select) nInput.select(); }
      return;
    }
    const unit = String(fd.get('unit') || 'day');
    const every = normalizeEvery({ n: rawN, unit });
    /* First due date: the chosen one for a new task; on edit it is only
       replaced when the person actually moved it, so simply saving an old
       task never turns its past start date into a fresh anchor. */
    const dueInput = form.querySelector('input[name=firstDue]');
    const chosenFirst = String(fd.get('firstDue') || '');
    const prefill = String(dueInput && dueInput.dataset.prefill || '');
    let firstDue = existing && isValidISODate(existing.firstDue) ? existing.firstDue : '';
    if (!existing) firstDue = isValidISODate(chosenFirst) ? chosenFirst : todayISO();
    else if (isValidISODate(chosenFirst) && chosenFirst !== prefill) firstDue = chosenFirst;
    const task = {
      id: existing ? existing.id : uid(),
      name,
      icon: String(fd.get('icon') || 'heart'),
      every,
      scope,
      pigIds,
      startDate: existing && isValidISODate(existing.startDate) ? existing.startDate : (firstDue || todayISO()),
      ...(firstDue ? { firstDue } : {}),
      paused: !!fd.get('paused'),
      archivedAt: existing ? (existing.archivedAt || null) : null,
      isDefault: existing ? !!existing.isDefault : false,
      ...(concernId ? { concernId } : {}),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };
    /* A default task keeps its stable key only while its name is untouched;
       renaming it turns it into the person's own text, in their own words. */
    if (existing && existing.nameKey) {
      if (name === taskTitle(existing)) task.nameKey = existing.nameKey;
    }
    if (existing) {
      const { id: _id, createdAt: _created, isDefault: _def, startDate, ...rest } = task;
      const moved = onlyChanged(form, fd, { ...rest, startDate }, {
        every: ['n', 'unit'], pigIds: ['scope', 'pigIds'], scope: ['scope'], startDate: ['firstDue'],
      });
      /* Removing the concern link must clear it, not leave the old one. */
      if (concernField && !concernId && existing.concernId) moved.concernId = null;
      await db.patch('tasks', existing.id, moved);
    } else {
      await db.put('tasks', task);
    }
    closeSheet(true);
    toast(existing ? t('toast.task_updated', { name }) : t('toast.task_saved', { name }));
    await refresh();
    badge();
  }, t('error.generic'));
}

/** Write a log and update the row in place (no route(), so no scroll jump). */
async function logCare(taskId, pigId, date, skipped = false) {
  return guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return null;
    const when = isValidISODate(date) ? date : todayISO();
    await db.put('logs', {
      id: uid(), taskId, pigId: pigId || null, date: when,
      createdAt: new Date().toISOString(), ...(skipped ? { skipped: true } : {}),
    });
    const row = await careRowFor(taskId, pigId || null);
    if (row) updateCareRowEl(row);
    await refreshCare(taskId);
    badge();
    return { task, row, date: when };
  }, t('error.generic'));
}

export async function completeCare(taskId, pigId, date = todayISO()) {
  const res = await logCare(taskId, pigId, date);
  if (!res) return;
  const name = taskTitle(res.task);
  const msg = res.date === todayISO()
    ? t('toast.done_today', { name })
    : t('toast.done_on', { name, date: fmtDate(res.date) });
  toast(msg, {
    action: t('undo.label'),
    timeout: 5000,
    onAction: () => undoLast(taskId, pigId),
  });
}

export async function completeCareGroup(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    const rows = (await careRows(true)).filter((r) => r.task.id === taskId
      && (r.state === 'overdue' || r.state === 'today'));
    if (!rows.length) { toast(t('toast.nothing_due')); return; }
    /* One transaction for the whole group: a quota hit on the third Chon can
       no longer leave two ticks behind and an error toast. */
    const now = new Date().toISOString();
    const logs = rows.map((row) => ({
      id: uid(), taskId, pigId: row.pigId || null, date: todayISO(), createdAt: now,
    }));
    const created = logs.map((log) => log.id);
    await db.transaction(['logs'], 'readwrite', (s) => {
      logs.forEach((log) => s.logs.put(log));
    });
    await refreshCare(taskId);
    badge();
    toast(t('toast.done_for_pigs', { n: rows.length, name: taskTitle(task) }), {
      action: t('undo.label'),
      timeout: 5000,
      onAction: async () => {
        await guarded(async () => {
          for (const id of created) await db.del('logs', id);
          await refreshCare(taskId);
          badge();
          toast(t('toast.checkins_undone'));
        }, t('error.generic'));
      },
    });
  }, t('error.generic'));
}

export async function skipCare(taskId, pigId) {
  const res = await logCare(taskId, pigId, todayISO(), true);
  if (res) toast(t('toast.skipped', { name: taskTitle(res.task) }));
}

export async function undoLast(taskId, pigId) {
  await guarded(async () => {
    const logs = await db.byIndex('logs', 'taskId', taskId);
    const mine = logs.filter((l) => (l.pigId || null) === (pigId || null));
    if (!mine.length) { toast(t('toast.nothing_to_undo')); return; }
    /* The latest *action*, not the latest care date: a back-dated check-in
       must not make Today's tick the one that disappears. */
    const last = latestLog(mine);
    await db.del('logs', last.id);
    const row = await careRowFor(taskId, pigId || null);
    if (row) updateCareRowEl(row);
    /* The home hero names the pigs still to do: after an undo it has to be
       rebuilt, not just patched — otherwise the undone pig stays missing. */
    await refreshCare(taskId);
    badge();
    toast(t('toast.undo_done'));
  }, t('error.generic'));
}

export async function careMenu(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  const row = await careRowFor(taskId, pigId || null);
  const title = taskTitle(task);
  const who = row && row.pigName && task.scope !== 'household' ? ` · ${row.pigName}` : '';
  openSheet(`${sheetHead(`${title}${who}`)}
    <div class="menu-list">
      <button type="button" class="menu-item" data-action="care-done" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">${esc(t('sheet.done_today'))}</button>
      <button type="button" class="menu-item" data-action="care-date" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">${esc(t('sheet.done_other'))}</button>
      <button type="button" class="menu-item" data-action="care-skip" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">${esc(t('sheet.skip'))}</button>
      <button type="button" class="menu-item" data-action="care-undo" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">${esc(t('sheet.undo_last'))}</button>
      <button type="button" class="menu-item" data-action="calendar-task" data-task="${esc(taskId)}">${esc(t('calendar.add'))}</button>
      <button type="button" class="menu-item" data-action="edit-task" data-task="${esc(taskId)}">${esc(t('sheet.edit_task'))}</button>
    </div>
    <p class="tiny muted mt-10">${esc(row && row.last ? t('sheet.last_done', { date: fmtDate(row.last.date) }) : t('sheet.no_checkin'))} · ${esc(everyLabel(taskEvery(task)))}</p>`, title);
}

export async function careDateForm(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  openSheet(`${sheetHead(t('sheet.done_on_title'))}
    <form data-form="care-date" data-id="${esc(taskId)}" data-pig="${esc(pigId || '')}" novalidate>
      <p class="tiny muted mb-10">${esc(t('sheet.done_on_question', { name: taskTitle(task) }))}</p>
      <div class="field"><label for="care-date-input">${esc(t('common.date'))}</label>
        <input id="care-date-input" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
      <div class="btn-row"><button class="btn block" type="submit">${esc(t('sheet.save_checkin'))}</button></div>
    </form>`, t('sheet.done_on_title'));
}

export async function saveCareDate(form) {
  const fd = new FormData(form);
  const taskId = String(form.dataset.id || '');
  const date = String(fd.get('date') || todayISO());
  const pigId = String(form.dataset.pig || '') || null;
  closeSheet(true);
  await completeCare(taskId, pigId, date);
}

export async function toggleTaskPause(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    task.paused = !task.paused;
    await db.put('tasks', task);
    closeSheet(true);
    const name = taskTitle(task);
    toast(t(task.paused ? 'toast.task_paused' : 'toast.task_resumed', { name }));
    await refresh(); badge();
  }, t('error.generic'));
}

export async function toggleTaskArchive(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    task.archivedAt = task.archivedAt ? null : new Date().toISOString();
    await db.put('tasks', task);
    closeSheet(true);
    const name = taskTitle(task);
    toast(t(task.archivedAt ? 'toast.task_archived' : 'toast.task_back', { name }));
    await refresh(); badge();
  }, t('error.generic'));
}

export async function deleteTask(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    const logs = await db.byIndex('logs', 'taskId', taskId);
    const choice = await confirmSheet({
      title: t('confirm.delete_task_title', { name: taskTitle(task) }),
      body: `<p>${esc(t(logs.length ? 'confirm.task_has_logs' : 'confirm.task_no_logs', { n: logs.length }))}</p><p class="tiny muted">${esc(t('confirm.task_logs_foot'))}</p>`,
      okLabel: t('confirm.delete_everything'),
      danger: true,
      extra: logs.length ? { label: t('confirm.delete_keep_history'), value: 'keep' } : null,
      cancelLabel: t('common.cancel'),
    });
    if (choice === null || choice === false) return;
    const keep = choice === 'keep';
    await db.transaction(['tasks', 'logs'], 'readwrite', (s) => {
      s.tasks.delete(taskId);
      if (!keep) logs.forEach((l) => s.logs.delete(l.id));
    });
    closeSheet(true);
    toast(t(keep ? 'toast.task_deleted_keep' : 'toast.task_deleted'));
    await refresh(); badge();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* symptoms (dossiers + dated check-ins)                               */
/* ------------------------------------------------------------------ */
export async function openSymptomForm(pigId = '') {
  const pigs = await getPigs();
  if (!pigs.length) { toast(t('toast.add_pig_first')); return; }
  const known = !!pigId && pigs.some((p) => p.id === pigId);
  const chosen = known ? pigId : (pigId ? '' : pigs[0].id);
  openSheet(symptomFormHTML(chosen, pigs, null, known), t('form.symptom.new_title'));
}

export async function editSymptom(symptomId) {
  const [symptom, pigs] = await Promise.all([db.get('symptoms', symptomId), getPigs()]);
  if (!symptom) return;
  openSheet(symptomFormHTML(symptom.pigId, pigs, symptom), symptom.title);
}

export async function saveSymptom(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const existing = id ? await db.get('symptoms', id) : null;
    const title = String(fd.get('title') || '').trim();
    if (!title) { toast(t('toast.title_needed')); return; }
    const date = String(fd.get('date') || todayISO());
    if (!isValidISODate(date)) { toast(t('toast.valid_start')); return; }
    const notes = String(fd.get('notes') || '').trim();
    if (!existing) {
      const pigId = String(fd.get('pigId') || '');
      if (!pigId) { toast(t('toast.pick_pig')); return; }
      /* A photo is a help, never a condition: a concern can be noted without
         one, and dated photos can be added later from its own screen. */
      const files = Array.from((form.querySelector('input[name=photos]') || {}).files || []);
      if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
      const entry = {
        id: uid(), pigId, title, notes, status: 'open', startDate: date, date,
        resolvedAt: null, createdAt: new Date().toISOString(),
      };
      const checkins = [];
      for (const file of files.slice(0, 12)) {
        checkins.push({ id: uid(), symptomId: entry.id, takenAt: date, note: notes, blob: await compressImage(file, 1200, 0.82), createdAt: new Date().toISOString() });
      }
      await db.transaction(['symptoms', 'photos'], 'readwrite', (s) => {
        s.symptoms.put(entry);
        checkins.forEach((c) => s.photos.put(c));
      });
      closeSheet(true);
      toast(t('toast.symptom_saved'));
      location.hash = `#/symptom/${entry.id}`;
      await refresh();
      return;
    }
    /* Only the fields this sheet changed: a title typed in another tab stays. */
    await db.patch('symptoms', existing.id, onlyChanged(form, fd,
      { title, notes, startDate: date, date },
      { startDate: ['date'], date: ['date'] }));
    closeSheet(true);
    toast(t('toast.dossier_updated'));
    await refresh();
  }, t('error.generic'));
}

export async function openCheckinForm(symptomId) {
  const symptom = await db.get('symptoms', symptomId);
  if (!symptom) return;
  openSheet(checkinFormHTML(symptom), t('form.checkin.title'));
}

export async function saveCheckin(form) {
  const symptomId = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const fd = new FormData(form);
    const date = String(fd.get('date') || todayISO());
    if (!isValidISODate(date)) { toast(t('toast.valid_start')); return; }
    const file = (form.querySelector('input[name=photo]') || {}).files?.[0];
    if (!file) { toast(t('toast.photo_needed')); return; }
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
    const blob = await compressImage(file, 1200, 0.82);
    await db.put('photos', {
      id: uid(), symptomId, takenAt: date,
      note: String(fd.get('note') || '').trim(),
      blob, createdAt: new Date().toISOString(),
    });
    closeSheet(true);
    toast(t('toast.checkin_added'));
    await refresh();
  }, t('error.generic'));
}

export async function deleteCheckin(photoId, symptomId) {
  const ok = await confirmSheet({
    title: t('confirm.delete_checkin_title'),
    body: `<p>${esc(t('confirm.delete_checkin_body'))}</p>`,
    okLabel: t('confirm.delete_checkin'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await db.del('photos', photoId);
    toast(t('toast.checkin_deleted'));
    await refresh();
  }, t('error.generic'));
}

export async function toggleSymptomStatus(symptomId) {
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const resolved = symptom.status !== 'resolved';
    symptom.status = resolved ? 'resolved' : 'open';
    symptom.resolvedAt = resolved ? new Date().toISOString() : null;
    await db.put('symptoms', symptom);
    toast(t(resolved ? 'toast.concern_resolved' : 'toast.concern_reopened'));
    /* Resolving never touches the care tasks: the person is offered to archive
       them, one tap, and saying no leaves everything exactly as it was. */
    if (resolved) {
      const linked = tasksForConcern(await db.all('tasks'), symptomId);
      if (linked.length) {
        const names = linked.map((x) => taskTitle(x)).join(', ');
        const ok = await confirmSheet({
          title: t('symptom.archive_title'),
          body: `<p>${esc(t(linked.length > 1 ? 'symptom.archive_body_many' : 'symptom.archive_body', { names }))}</p>`,
          okLabel: t('symptom.archive_ok'),
          cancelLabel: t('symptom.archive_keep'),
        });
        if (ok) {
          const now = new Date().toISOString();
          await db.putMany('tasks', linked.map((x) => ({ ...x, archivedAt: now })));
          toast(t(linked.length > 1 ? 'toast.care_archived_many' : 'toast.care_archived', { name: names }));
          badge();
        }
      }
    }
    await refresh();
  }, t('error.generic'));
}

/**
 * Delete a concern with its photos, in one commit, detaching every link that
 * pointed at it (tasks, treatments, visits, appointments): a shared row stays,
 * never with a `concernId`/`symptomId` that no longer exists.
 */
export async function removeSymptom(symptomId) {
  const symptom = await db.get('symptoms', symptomId);
  if (!symptom) return null;
  const photos = await db.byIndex('photos', 'symptomId', symptomId);
  const treatments = await db.byIndex('treatments', 'symptomId', symptomId);
  const tasks = (await db.all('tasks')).filter((x) => x.concernId === symptomId);
  const visits = (await db.all('visits')).filter((v) => v.symptomId === symptomId);
  const appointments = (await db.all('appointments')).filter((a) => a.concernId === symptomId);
  const snapshot = { symptoms: [symptom], photos, treatments, tasks, visits, appointments };
  await db.transaction(['symptoms', 'photos', 'treatments', 'tasks', 'visits', 'appointments'], 'readwrite', (s) => {
    s.symptoms.delete(symptomId);
    photos.forEach((p) => s.photos.delete(p.id));
    /* Treatments, care tasks, visits and appointments stay in the log, now
       on their own. */
    treatments.forEach((x) => s.treatments.put({ ...x, symptomId: null }));
    tasks.forEach((x) => s.tasks.put({ ...x, concernId: null }));
    visits.forEach((v) => s.visits.put({ ...v, symptomId: null }));
    appointments.forEach((a) => s.appointments.put({ ...a, concernId: null }));
  });
  armUndo(snapshot, t('toast.dossier_deleted'));
  return symptom;
}

export async function deleteSymptom(symptomId) {
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const photos = await db.byIndex('photos', 'symptomId', symptomId);
    const ok = await confirmSheet({
      title: t('confirm.delete_dossier_title', { title: symptom.title }),
      body: `<p>${esc(t('confirm.delete_dossier_body', { n: photos.length }))}</p>`,
      okLabel: t('confirm.delete_dossier'),
      danger: true,
    });
    if (!ok) return;
    await removeSymptom(symptomId);
    closeSheet(true);
    location.hash = `#/pig/${symptom.pigId}/photos`;
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* treatments                                                          */
/* ------------------------------------------------------------------ */
export async function openTreatmentForm(pigId = '', symptomId = '', treatmentId = '') {
  const treatment = treatmentId ? await db.get('treatments', treatmentId) : null;
  const ownerId = treatment ? treatment.pigId : pigId;
  const pig = ownerId ? await db.get('pigs', ownerId) : null;
  if (!pig) { toast(t('toast.add_pig_first')); return; }
  const concerns = await db.byIndex('symptoms', 'pigId', pig.id);
  const title = treatment ? treatment.name : t('form.treatment.new_title');
  openSheet(treatmentFormHTML(pig, concerns, treatment, symptomId || (treatment && treatment.symptomId) || ''), title);
}

/** The care task behind an optional reminder: once a day, anchored today. */
function reminderTask(treatment, existing = null) {
  return {
    id: existing ? existing.id : uid(),
    name: treatment.name,
    icon: 'pill',
    every: { n: 1, unit: 'day' },
    scope: 'pigs',
    pigIds: [treatment.pigId],
    startDate: existing && isValidISODate(existing.startDate) ? existing.startDate : todayISO(),
    firstDue: existing && isValidISODate(existing.firstDue) ? existing.firstDue : todayISO(),
    paused: false,
    archivedAt: existing ? (existing.archivedAt || null) : null,
    isDefault: false,
    treatmentId: treatment.id,
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
  };
}

export async function saveTreatment(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const existing = id ? await db.get('treatments', id) : null;
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast(t('toast.treatment_named')); return; }
    const pigId = String(fd.get('pigId') || (existing && existing.pigId) || '');
    if (!isValidId(pigId)) { toast(t('toast.pick_pig')); return; }
    const startDate = String(fd.get('startDate') || '');
    if (!isValidISODate(startDate)) { toast(t('toast.treatment_date')); return; }
    const endRaw = String(fd.get('endDate') || '');
    const endDate = isValidISODate(endRaw) ? endRaw : null;
    const daysRaw = String(fd.get('durationDays') || '').trim();
    const durationDays = /^\d+$/.test(daysRaw) && Number(daysRaw) >= 1 && Number(daysRaw) <= 3650
      ? Number(daysRaw) : null;
    const perDayRaw = Number(fd.get('perDay') || 0);
    const perDay = Number.isInteger(perDayRaw) && perDayRaw >= 1 && perDayRaw <= 24 ? perDayRaw : null;
    const symptomRaw = String(fd.get('symptomId') || '');
    /* A concern belongs to one Chon: a forged value from another dossier is
       dropped instead of linking a treatment to a stranger's concern. */
    let symptomId = isValidId(symptomRaw) ? symptomRaw : null;
    if (symptomId) {
      const concern = await db.get('symptoms', symptomId);
      if (!concern || concern.pigId !== pigId) symptomId = null;
    }
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
    const record = {
      id: existing ? existing.id : uid(),
      pigId,
      symptomId,
      name,
      dose: String(fd.get('dose') || '').trim(),
      form: String(fd.get('form') || '').trim(),
      frequency: String(fd.get('frequency') || '').trim(),
      perDay,
      startDate,
      endDate,
      durationDays,
      status: existing ? existing.status : 'active',
      notes: String(fd.get('notes') || '').trim(),
      remind: false,
      taskId: existing ? (existing.taskId || null) : null,
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };
    /* Several doses a day never get an hourly reminder: the frequency stays
       written and that's all. */
    const wantsRemind = !!fd.get('remind') && (perDay == null || perDay <= 1)
      && treatmentStatus(record, todayISO()) === 'active';
    record.remind = wantsRemind;

    let taskPut = null;
    const linked = record.taskId ? await db.get('tasks', record.taskId) : null;
    if (wantsRemind) {
      taskPut = reminderTask(record, linked);
      record.taskId = taskPut.id;
    } else if (linked) {
      /* Reminder turned off: the care task is archived, never deleted, so its
         past ticks stay in the log. */
      taskPut = { ...linked, archivedAt: linked.archivedAt || new Date().toISOString() };
      record.taskId = null;
    }
    if (existing) {
      const { id: _id, createdAt: _created, status: _status, startDate: _s, ...fields } = record;
      await db.patch('treatments', existing.id, onlyChanged(form, fd, { ...fields, startDate },
        { endDate: ['endDate', 'durationDays'], durationDays: ['endDate', 'durationDays'] }));
    } else {
      await db.put('treatments', record);
    }
    if (taskPut) await db.put('tasks', taskPut);
    closeSheet(true);
    toast(t(existing ? 'toast.treatment_updated' : 'toast.treatment_saved'));
    if (wantsRemind) toast(t('toast.reminder_added'));
    await refresh();
    badge();
  }, t('error.generic'));
}

export async function toggleTreatmentDone(treatmentId) {
  await guarded(async () => {
    const treatment = await db.get('treatments', treatmentId);
    if (!treatment) return;
    const previous = { ...treatment };
    const task = treatment.taskId ? await db.get('tasks', treatment.taskId) : null;
    const today = todayISO();
    const active = treatmentStatus(treatment, today) === 'active';
    if (active) {
      const end = treatmentEnd(treatment);
      treatment.status = 'done';
      treatment.endDate = end && end < today ? end : today;
    } else {
      /* Reopening starts again from today: the past plan made it done. */
      treatment.status = 'active';
      treatment.endDate = null;
      treatment.durationDays = null;
    }
    await db.transaction(['treatments', 'tasks'], 'readwrite', (s) => {
      s.treatments.put(treatment);
      if (task) s.tasks.put({ ...task, archivedAt: active ? (task.archivedAt || new Date().toISOString()) : null });
    });
    toast(t(active ? 'toast.treatment_done' : 'toast.treatment_reopened'), {
      action: t('undo.label'),
      timeout: 5000,
      onAction: async () => {
        await guarded(async () => {
          await db.transaction(['treatments', 'tasks'], 'readwrite', (s) => {
            s.treatments.put(previous);
            if (task) s.tasks.put(task);
          });
          await refresh();
          toast(t('toast.undo_done'));
        }, t('error.generic'));
      },
    });
    await refresh();
    badge();
  }, t('error.generic'));
}

/** Remove one treatment (and archive its reminder), undoable. */
export async function removeTreatment(treatmentId) {
  const treatment = await db.get('treatments', treatmentId);
  if (!treatment) return null;
  const task = treatment.taskId ? await db.get('tasks', treatment.taskId) : null;
  const snapshot = { treatments: [treatment], tasks: task ? [task] : [] };
  await db.transaction(['treatments', 'tasks'], 'readwrite', (s) => {
    s.treatments.delete(treatmentId);
    if (task) s.tasks.put({ ...task, archivedAt: task.archivedAt || new Date().toISOString() });
  });
  armUndo(snapshot, t('toast.treatment_deleted'));
  return treatment;
}

export async function deleteTreatment(treatmentId) {
  const treatment = await db.get('treatments', treatmentId);
  if (!treatment) return;
  const ok = await confirmSheet({
    title: t('confirm.delete_treatment_title', { name: treatment.name }),
    body: `<p>${esc(t('confirm.delete_treatment_body'))}</p>`,
    okLabel: t('confirm.delete_treatment'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await removeTreatment(treatmentId);
    closeSheet(true);
    await refresh();
    badge();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* visits and appointments                                             */
/* ------------------------------------------------------------------ */
/** The concerns of every Chon, in the shape both sheets read. */
async function concernChoices(pigs) {
  const symptoms = await db.all('symptoms');
  const byId = new Map(pigs.map((p) => [p.id, p]));
  return symptoms
    .filter((s) => byId.has(s.pigId))
    .map((s) => ({ id: s.id, title: s.title, pigId: s.pigId, status: s.status, resolvedAt: s.resolvedAt, date: s.startDate || s.date, pigName: byId.get(s.pigId).name }));
}

/** The single add button of the Véto screen: one sheet, two choices. */
export function openAddVetoSheet(pigId = '') {
  openSheet(addVetoSheetHTML(pigId), t('appt.add_menu_title'));
}

export async function openVisitForm(pigId = '', concernId = '') {
  const [pigs, symptoms] = await Promise.all([getPigs(), db.all('symptoms')]);
  if (!pigs.length) { toast(t('toast.add_pig_first')); return; }
  const known = !!pigId && pigs.some((p) => p.id === pigId);
  const chosen = known ? pigId : (pigId ? '' : pigs[0].id);
  const byId = new Map(pigs.map((p) => [p.id, p]));
  const concerns = symptoms
    .filter((s) => byId.has(s.pigId))
    .map((s) => ({ id: s.id, title: s.title, pigId: s.pigId, status: s.status, resolvedAt: s.resolvedAt, date: s.startDate || s.date, pigName: byId.get(s.pigId).name }));
  openSheet(visitFormHTML(chosen, pigs, null, known, concerns, concernId), t('form.visit.title'));
}

export async function editVisit(visitId) {
  const [visit, pigs, symptoms] = await Promise.all([db.get('visits', visitId), getPigs(), db.all('symptoms')]);
  if (!visit) return;
  const byId = new Map(pigs.map((p) => [p.id, p]));
  const concerns = symptoms
    .filter((s) => byId.has(s.pigId))
    .map((s) => ({ id: s.id, title: s.title, pigId: s.pigId, status: s.status, resolvedAt: s.resolvedAt, date: s.startDate || s.date, pigName: byId.get(s.pigId).name }));
  openSheet(visitFormHTML(visit.pigId, pigs, visit, false, concerns), t('form.visit.edit_title'));
}

export async function saveVisit(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const existing = id ? await db.get('visits', id) : null;
    const pigId = String(fd.get('pigId') || '');
    const reason = String(fd.get('reason') || '').trim();
    if (!pigId) { toast(t('toast.pick_pig')); return; }
    if (!reason) { toast(t('toast.reason_needed')); return; }
    /* A forged/typed value must not become "3 mars" from a 31 February. */
    const visitDate = String(fd.get('date') || todayISO());
    if (!isValidISODate(visitDate)) { toast(t('toast.valid_start')); return; }
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
    const file = form.querySelector('input[name=invoice]').files[0];
    const invoice = file ? await compressImage(file, 1200, 0.8) : (existing ? existing.invoice : null);
    const visitId = existing ? existing.id : uid();
    /* Optional link to a health concern: only one of this Chon's, never a
       forged id pointing at another dossier. */
    const symptomRaw = String(fd.get('symptomId') || '');
    let symptomId = isValidId(symptomRaw) ? symptomRaw : null;
    if (symptomId) {
      const concern = await db.get('symptoms', symptomId);
      if (!concern || concern.pigId !== pigId) symptomId = null;
    }
    const costRaw = Number(fd.get('cost') || 0);
    const fields = {
      pigId,
      date: visitDate,
      reason,
      treatment: String(fd.get('treatment') || '').trim(),
      symptomId,
      cost: Number.isFinite(costRaw) && costRaw > 0 ? Math.min(costRaw, 10000000) : 0,
      ...(file ? { invoice: invoice || null } : {}),
    };
    if (existing) {
      /* Only what this sheet changed: a note typed in another tab stays. */
      await db.patch('visits', existing.id, onlyChanged(form, fd, fields));
    } else {
      await db.put('visits', {
        id: visitId, ...fields, invoice: invoice || null, createdAt: new Date().toISOString(),
      });
    }
    /* A visit logged from a past appointment closes it and keeps the link, so
       the row leaves "À venir" without deleting anything. */
    const linkedId = String(fd.get('appointmentId') || '');
    let linkedAppointment = null;
    if (isValidId(linkedId)) {
      const appointment = await db.get('appointments', linkedId);
      if (appointment) {
        linkedAppointment = appointment;
        await db.put('appointments', {
          ...appointment, status: 'done', visitId, doneAt: new Date().toISOString(),
        });
      }
    }
    closeSheet(true);
    const undoAppointment = linkedAppointment && !existing
      ? {
        action: t('undo.label'),
        timeout: 5000,
        onAction: async () => {
          await guarded(async () => {
            await db.transaction(['visits', 'appointments'], 'readwrite', (s) => {
              s.visits.delete(visitId);
              s.appointments.put({
                ...linkedAppointment, status: 'open', visitId: null, doneAt: null,
              });
            });
            toast(t('toast.undo_done'));
            await refresh();
          }, t('error.generic'));
        },
      }
      : undefined;
    toast(t(existing ? 'toast.visit_updated' : 'toast.visit_saved'), undoAppointment);
    await refresh();
  }, t('error.generic'));
}

/** Remove one visit, undoable. */
export async function removeVisit(visitId) {
  const visit = await db.get('visits', visitId);
  if (!visit) return null;
  await db.del('visits', visitId);
  armUndo({ visits: [visit] }, t('toast.visit_deleted'));
  return visit;
}

export async function deleteVisit(visitId, pigId) {
  const ok = await confirmSheet({
    title: t('confirm.delete_visit_title'),
    body: `<p>${esc(t('confirm.delete_visit_body'))}</p>`,
    okLabel: t('confirm.delete_visit'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await removeVisit(visitId);
    closeSheet(true);
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* appointments                                                        */
/* ------------------------------------------------------------------ */
/**
 * `pigId` locks the Chon when the sheet comes from that Chon's page.
 * `focusDate` is the "Fixer une date" gesture: same form, the date first.
 */
export async function openAppointmentForm(pigId = '', appointmentId = '', options = {}) {
  const [pigs, appointment] = await Promise.all([
    getPigs(),
    appointmentId ? db.get('appointments', appointmentId) : Promise.resolve(null),
  ]);
  if (!pigs.length) { toast(t('toast.add_pig_first')); return; }
  const known = !!pigId && pigs.some((p) => p.id === pigId);
  const chosen = known ? pigId : (appointment ? appointment.pigId : pigs[0].id);
  const concerns = await concernChoices(pigs);
  openSheet(
    appointmentFormHTML(chosen, pigs, appointment, known || !!appointment, concerns, options.concernId || ''),
    t(appointment ? 'form.appointment.edit_title' : 'form.appointment.title'),
  );
  if (options.focusDate) {
    /* Choosing "Fixer une date" means a day is about to be picked: the
       "no date yet" tick is cleared so the field is usable straight away. */
    const toggle = document.querySelector('input[name="noDate"]');
    if (toggle) toggle.checked = false;
    const date = document.getElementById('appt-date');
    const time = document.getElementById('appt-time');
    for (const el of [date, time]) if (el) el.disabled = false;
    if (date) date.focus();
  }
}

export async function saveAppointment(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const existing = id ? await db.get('appointments', id) : null;
    const pigId = String(fd.get('pigId') || '');
    const title = String(fd.get('title') || '').trim();
    const noDate = fd.get('noDate') === 'on';
    const date = noDate ? null : (isValidISODate(String(fd.get('date') || '')) ? String(fd.get('date')) : null);
    if (!pigId) { toast(t('toast.pick_pig')); return; }
    if (!title) { toast(t('appt.title_needed')); return; }
    if (!noDate && !date) { toast(t('form.appointment.date_needed')); return; }
    if (btn) { btn.disabled = true; btn.textContent = t('common.saving'); }
    const time = !noDate && isValidTime(String(fd.get('time') || '')) ? String(fd.get('time')) : null;
    const fields = {
      pigId,
      title,
      date,
      time,
      place: String(fd.get('place') || '').trim().slice(0, APPOINTMENT_LIMITS.place),
      notes: String(fd.get('notes') || '').trim().slice(0, APPOINTMENT_LIMITS.notes),
      concernId: isValidId(String(fd.get('concernId') || '')) ? String(fd.get('concernId')) : null,
    };
    if (existing) {
      const moved = onlyChanged(form, fd, fields, { date: ['date', 'noDate'], time: ['time', 'noDate'] });
      await db.patch('appointments', existing.id, moved);
    } else {
      await db.put('appointments', {
        id: uid(), ...fields, status: 'open', visitId: null,
        createdAt: new Date().toISOString(), doneAt: null,
      });
    }
    closeSheet(true);
    toast(t(existing ? 'appt.updated' : 'appt.saved'));
    await refresh();
  }, t('error.generic'));
}

/** "Fixer une date": the appointment form, the date field first. */
export function setAppointmentDate(appointmentId) {
  return openAppointmentForm('', appointmentId, { focusDate: true });
}

/** "Noter la visite": the visit sheet opens filled in, linked to the row. */
export async function appointmentToVisit(appointmentId) {
  const appointment = await db.get('appointments', appointmentId);
  if (!appointment) return;
  const pigs = await getPigs();
  if (!pigs.length) { toast(t('toast.add_pig_first')); return; }
  const concerns = await concernChoices(pigs);
  const prefill = {
    pigId: appointment.pigId,
    date: appointment.date || todayISO(),
    reason: appointment.title,
    symptomId: appointment.concernId,
    treatment: '',
    cost: null,
    invoice: null,
  };
  openSheet(
    visitFormHTML(appointment.pigId, pigs, prefill, true, concerns, '', appointment.id),
    t('form.visit.title'),
  );
}

/** Cancelling keeps the row: it is part of the log, never erased. */
export async function cancelAppointment(appointmentId) {
  const appointment = await db.get('appointments', appointmentId);
  if (!appointment) return;
  const ok = await confirmSheet({
    title: t('appt.cancel_title'),
    body: `<p>${esc(t('appt.cancel_body'))}</p>`,
    okLabel: t('appt.cancel_ok'),
    cancelLabel: t('common.cancel'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await db.patch('appointments', appointment.id, {
      status: 'cancelled', doneAt: new Date().toISOString(),
    });
    closeSheet(true);
    toast(t('appt.cancelled'));
    await refresh();
  }, t('error.generic'));
}

/** Remove one appointment, undoable. */
export async function removeAppointment(appointmentId) {
  const appointment = await db.get('appointments', appointmentId);
  if (!appointment) return null;
  await db.del('appointments', appointmentId);
  armUndo({ appointments: [appointment] }, t('appt.deleted'));
  return appointment;
}

export async function deleteAppointment(appointmentId) {
  const ok = await confirmSheet({
    title: t('form.appointment.delete'),
    body: `<p>${esc(t('appt.cancel_body'))}</p>`,
    okLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await removeAppointment(appointmentId);
    closeSheet(true);
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* doses                                                               */
/* ------------------------------------------------------------------ */
/** One tap = one dose, stored on the treatment itself. No new table. */
export async function recordDose(treatmentId) {
  await guarded(async () => {
    const treatment = await db.get('treatments', treatmentId);
    if (!treatment) return;
    const today = todayISO();
    const progress = doseProgress(treatment, today);
    if (!progress) return;
    if (progress.done >= progress.total) { toast(t('dose.full')); return; }
    /* Merge the dose list at write time, not the whole stale record. */
    await db.patch('treatments', treatment.id, { doses: addDose(treatment) });
    toast(t('dose.added'));
    await refresh();
  }, t('error.generic'));
}

/** Undo the last dose of today: the counter goes back by one. */
export async function undoDose(treatmentId) {
  await guarded(async () => {
    const treatment = await db.get('treatments', treatmentId);
    if (!treatment) return;
    await db.patch('treatments', treatment.id, { doses: removeDose(treatment, todayISO()) });
    toast(t('dose.removed'));
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* weigh-in                                                            */
/* ------------------------------------------------------------------ */
export async function saveWeight(pigId) {
  const input = document.getElementById('grams');
  if (!input) return;
  const grams = Number(input.value);
  if (!input.value || !Number.isFinite(grams) || grams < 50 || grams > 3000) {
    toast(t('toast.weight_range'));
    input.focus();
    return;
  }
  const dateInput = document.getElementById('weigh-date');
  const at = (dateInput && dateInput.value) || todayISO();
  if (!isValidISODate(at)) { toast(t('toast.valid_date')); return; }
  const pig = await db.get('pigs', pigId);
  if (!pig) return;

  const points = (await db.byIndex('weights', 'pigId', pigId)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const risk = weightGuard(points, Math.round(grams));
  if (risk) {
    const ok = await confirmSheet({
      title: t('confirm.scale_title'),
      body: `<p>${t('confirm.scale_body', { pct: Math.round(risk.pct), name: esc(pig.name) })}</p>
        <p class="tiny muted">${esc(t('confirm.scale_last', { grams: fmtGrams(risk.prev.grams), date: fmtDate(risk.prev.at) }))}</p>`,
      okLabel: t('confirm.save_anyway'),
      cancelLabel: t('confirm.reweigh'),
    });
    if (!ok) { input.focus(); input.select(); return; }
  }

  const saved = await guarded(async () => {
    const weight = { id: uid(), pigId, grams: Math.round(grams), at, createdAt: new Date().toISOString() };
    await db.put('weights', weight);
    return weight;
  }, t('error.generic'));
  if (!saved) return;

  input.value = '';
  input.focus();
  toast(t('toast.weight_saved', { grams: fmtGrams(Math.round(grams)), name: pig.name }), {
    action: t('undo.label'),
    timeout: 5000,
    onAction: async () => {
      await guarded(async () => {
        await db.del('weights', saved.id);
        const box = document.getElementById('weigh-feedback');
        if (box) box.innerHTML = '';
        await renderWeighToday();
        const gramsInput = document.getElementById('grams');
        if (gramsInput) gramsInput.focus({ preventScroll: true });
        emit('wheekly:badge');
        toast(t('toast.weight_removed'));
      }, t('error.generic'));
    },
  });
  await renderWeighFeedback(pigId);
  await refreshWeigh();
  emit('wheekly:badge');
}

export async function editWeight(weightId) {
  const weight = await db.get('weights', weightId);
  if (!weight) return;
  const pig = await db.get('pigs', weight.pigId);
  if (!pig) return;
  openSheet(weightFormHTML(pig, weight), t('form.weight.title'));
}

export async function saveWeightEdit(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const weight = await db.get('weights', id);
    if (!weight) return;
    const grams = Number(fd.get('grams'));
    if (!Number.isFinite(grams) || grams < 50 || grams > 3000) { toast(t('toast.weight_range')); return; }
    const at = String(fd.get('at') || weight.at);
    if (!isValidISODate(at)) { toast(t('toast.valid_start')); return; }
    weight.grams = Math.round(grams);
    weight.at = at;
    await db.put('weights', weight);
    closeSheet(true);
    toast(t('toast.weight_updated'));
    await refresh();
  }, t('error.generic'));
}

export async function deleteWeight(weightId) {
  await guarded(async () => {
    const weight = await db.get('weights', weightId);
    if (!weight) return;
    const ok = await confirmSheet({
      title: t('confirm.delete_weight_title'),
      body: `<p>${esc(t('confirm.delete_weight_body', { grams: fmtGrams(weight.grams), date: fmtDate(weight.at) }))}</p>`,
      okLabel: t('confirm.delete_weight'),
      danger: true,
    });
    if (!ok) return;
    await db.del('weights', weightId);
    closeSheet(true);
    toast(t('toast.weight_deleted'));
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* reset                                                               */
/* ------------------------------------------------------------------ */
export async function resetAll() {
  const ok = await confirmSheet({
    title: t('confirm.erase_title'),
    body: `<p>${esc(t('confirm.erase_body'))}</p>`,
    okLabel: t('confirm.erase_all'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    /* Clearing eight stores and seeding the defaults in eight separate
       transactions could stop halfway and leave an empty log. One commit. */
    const names = Object.keys(STORES);
    const defaults = defaultTasks();
    await db.transaction(names, 'readwrite', (s) => {
      names.forEach((name) => s[name].clear());
      defaults.forEach((task) => s.tasks.put(task));
    });
    toast(t('toast.data_erased'));
    location.hash = '#/';
    await refresh();
  }, t('error.generic'));
}

/* ------------------------------------------------------------------ */
/* calendar export                                                      */
/* ------------------------------------------------------------------ */

/** Web Share with a real file on Android, download everywhere else. */
async function deliverCalendar(text, filename) {
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const file = typeof File !== 'undefined'
    ? new File([blob], filename, { type: 'text/calendar' })
    : null;
  if (file && navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return true;
      }
    } catch (err) {
      /* A cancelled share is a decision, not a failure. */
      if (err && err.name === 'AbortError') return true;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

async function allCalendarData() {
  const [tasks, logs, pigs, treatments, symptoms, appointments] = await Promise.all([
    db.all('tasks'), db.all('logs'), db.all('pigs'), db.all('treatments'), db.all('symptoms'), db.all('appointments'),
  ]);
  return { tasks, logs, pigs, treatments, symptoms, appointments, today: todayISO() };
}

/** Full export from Settings, filtered by the saved calendar checkboxes. */
export async function exportCalendar() {
  await guarded(async () => {
    const prefs = getCalendarPrefs();
    const data = await allCalendarData();
    const events = calendarEvents({ ...data, include: prefs, alarm: prefs.alarm });
    if (!countEvents(events)) { toast(t('calendar.empty')); return; }
    const text = buildICS(events, { alarm: prefs.alarm });
    await deliverCalendar(text, calendarFileName(todayISO()));
    toast(t('calendar.toast', { n: countEvents(events) }));
  }, t('calendar.export_failed'));
}

/** One care task, from its action sheet: same UID, so a later full export replaces it. */
export async function exportTaskCalendar(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    const prefs = getCalendarPrefs();
    const [logs, pigs, treatments] = await Promise.all([db.all('logs'), db.all('pigs'), db.all('treatments')]);
    const event = taskCalendarEvent({ task, logs, pigs, treatments, today: todayISO(), alarm: prefs.alarm });
    if (!event) { toast(t('calendar.empty')); return; }
    await deliverCalendar(buildICS([event], { alarm: prefs.alarm }), calendarFileName(todayISO()));
    toast(t('calendar.toast', { n: 1 }));
  }, t('calendar.export_failed'));
}

/** One appointment, from its row: same UID, so a later export replaces it. */
export async function exportAppointmentCalendar(appointmentId) {
  await guarded(async () => {
    const appointment = await db.get('appointments', appointmentId);
    if (!appointment) return;
    const prefs = getCalendarPrefs();
    const [pig, concern] = await Promise.all([
      db.get('pigs', appointment.pigId),
      appointment.concernId ? db.get('symptoms', appointment.concernId) : null,
    ]);
    const event = appointmentCalendarEvent({ appointment, pig, concern, today: todayISO(), alarm: prefs.alarm });
    if (!event) { toast(t('calendar.empty')); return; }
    await deliverCalendar(buildICS([event], { alarm: prefs.alarm }), calendarFileName(todayISO()));
    toast(t('calendar.toast', { n: 1 }));
  }, t('calendar.export_failed'));
}

/** One treatment, from its concern screen: only that span leaves the phone. */
export async function exportTreatmentCalendar(treatmentId) {
  await guarded(async () => {
    const treatment = await db.get('treatments', treatmentId);
    if (!treatment) return;
    const prefs = getCalendarPrefs();
    const [pig, concern] = await Promise.all([
      db.get('pigs', treatment.pigId),
      treatment.symptomId ? db.get('symptoms', treatment.symptomId) : null,
    ]);
    const event = treatmentCalendarEvent({ treatment, pig, concern, today: todayISO(), alarm: prefs.alarm });
    if (!event) { toast(t('calendar.empty')); return; }
    await deliverCalendar(buildICS([event], { alarm: prefs.alarm }), calendarFileName(todayISO()));
    toast(t('calendar.toast', { n: 1 }));
  }, t('calendar.export_failed'));
}
