/* Wheekly — actions.js
   Every write goes through here. Views stay read-only.
   Each public action is wrapped by `guarded`, so a failed IndexedDB write
   (quota, blocked transaction) always ends in one clear toast instead of a
   silent no-op. */
import { db, getPigs, seedDefaults, STORES, careRowFor, careRows } from './db.js';
import { esc } from './text.js';
import { toast, openSheet, closeSheet, compressImage, emit, uid, confirmSheet, guarded } from './ui.js';
import { pigFormHTML, taskFormHTML, symptomFormHTML, checkinFormHTML, visitFormHTML, weightFormHTML } from './forms.js';
import { todayISO, normalizeEvery, isValidISODate, isValidId, everyLabel, fmtDate, weightGuard, plural } from './model.js';
import { renderWeighFeedback, renderWeighToday, refreshWeigh } from './views/weigh.js';
import { updateCareRowEl, refreshCare } from './views/care.js';

export const refresh = () => emit('wheekly:refresh');
const badge = () => emit('wheekly:badge');

/* ------------------------------------------------------------------ */
/* pigs                                                                */
/* ------------------------------------------------------------------ */
export async function openPigForm(pigId = '') {
  const pig = pigId ? await db.get('pigs', pigId) : null;
  openSheet(pigFormHTML(pig), pig ? `Edit ${pig.name}` : 'Add a pig');
}

export async function savePig(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('Give the pig a name first'); return; }
    const btn = form.querySelector('[type=submit]');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const existing = id ? await db.get('pigs', id) : null;
    const file = form.querySelector('input[name=photo]').files[0];
    const photo = file ? await compressImage(file, 900, 0.84) : (existing ? existing.photo : null);
    const pig = {
      id: existing ? existing.id : uid(),
      name,
      photo: photo || null,
      birthdate: String(fd.get('birthdate') || '') || null,
      notes: String(fd.get('notes') || '').trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };
    await db.put('pigs', pig);
    if (!existing) await extendDefaultsToPig(pig);
    closeSheet(true);
    toast(existing ? `${name} updated` : `${name} joined the herd`);
    if (location.hash.startsWith('#/weigh')) await refreshWeigh();
    else await refresh();
  }, 'Could not save that pig');
}

/** The three defaults follow every new pig (custom tasks keep their own scope). */
async function extendDefaultsToPig(pig) {
  const tasks = await db.all('tasks');
  const touched = tasks.filter((t) => t.isDefault && t.scope === 'pigs' && !t.archivedAt && !(t.pigIds || []).includes(pig.id));
  touched.forEach((t) => { t.pigIds = [...(t.pigIds || []), pig.id]; });
  if (touched.length) await db.putMany('tasks', touched);
}

export async function deletePig(pigId) {
  await guarded(async () => {
    const pig = await db.get('pigs', pigId);
    if (!pig) return;
    const [weights, visits, symptoms, logs] = await Promise.all([
      db.byIndex('weights', 'pigId', pigId),
      db.byIndex('visits', 'pigId', pigId),
      db.byIndex('symptoms', 'pigId', pigId),
      db.byIndex('logs', 'pigId', pigId),
    ]);
    const photos = [];
    for (const s of symptoms) photos.push(...await db.byIndex('photos', 'symptomId', s.id));
    const ok = await confirmSheet({
      title: `Delete ${pig.name}?`,
      body: `<p>Everything listed below is removed from this device. This cannot be undone.</p>
        <ul class="confirm-list">
          <li>${weights.length} weigh-in${weights.length === 1 ? '' : 's'}</li>
          <li>${visits.length} vet visit${visits.length === 1 ? '' : 's'}</li>
          <li>${symptoms.length} symptom dossier${symptoms.length === 1 ? '' : 's'} (${photos.length} photo${photos.length === 1 ? '' : 's'})</li>
          <li>${logs.length} care check-in${logs.length === 1 ? '' : 's'}</li>
          <li>${pig.photo ? '1 profile photo' : 'no profile photo'}</li>
        </ul>
        <p class="tiny muted">Its id is also removed from every care task.</p>`,
      okLabel: `Delete ${pig.name}`,
      danger: true,
    });
    if (!ok) return;
    const tasks = (await db.all('tasks')).filter((t) => (t.pigIds || []).includes(pigId));
    const now = new Date().toISOString();
    await db.transaction(['pigs', 'weights', 'visits', 'symptoms', 'photos', 'logs', 'tasks'], 'readwrite', (s) => {
      s.pigs.delete(pigId);
      weights.forEach((w) => s.weights.delete(w.id));
      visits.forEach((v) => s.visits.delete(v.id));
      symptoms.forEach((x) => s.symptoms.delete(x.id));
      photos.forEach((p) => s.photos.delete(p.id));
      logs.forEach((l) => s.logs.delete(l.id));
      tasks.forEach((t) => {
        t.pigIds = (t.pigIds || []).filter((id) => id !== pigId);
        if (!t.pigIds.length) t.archivedAt = t.archivedAt || now;
        s.tasks.put(t);
      });
    });
    closeSheet(true);
    toast(`${pig.name} removed`);
    location.hash = '#/pigs';
    await refresh();
  }, 'Could not delete that pig');
}

/* ------------------------------------------------------------------ */
/* care                                                                */
/* ------------------------------------------------------------------ */
export async function openTaskForm(taskId = '') {
  const [task, pigs] = await Promise.all([taskId ? db.get('tasks', taskId) : null, getPigs()]);
  openSheet(taskFormHTML(task, pigs), task ? task.name : 'New care task');
}

export async function saveTask(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const name = String(fd.get('name') || '').trim();
    if (!name) { toast('Name the task first'); return; }
    const existing = id ? await db.get('tasks', id) : null;
    const scope = fd.get('scope') === 'household' ? 'household' : 'pigs';
    const pigs = await getPigs();
    const picked = fd.getAll('pigIds').map(String).filter(isValidId);
    const pigIds = scope === 'household' ? [] : (picked.length ? picked : pigs.map((p) => p.id));
    if (scope === 'pigs' && pigs.length && !pigIds.length) { toast('Pick at least one pig'); return; }
    const startDate = String(fd.get('startDate') || todayISO());
    const task = {
      id: existing ? existing.id : uid(),
      name,
      icon: String(fd.get('icon') || 'heart'),
      every: normalizeEvery({ n: fd.get('n'), unit: String(fd.get('unit') || 'day') }),
      scope,
      pigIds,
      startDate: isValidISODate(startDate) ? startDate : todayISO(),
      paused: !!fd.get('paused'),
      archivedAt: existing ? (existing.archivedAt || null) : null,
      isDefault: existing ? !!existing.isDefault : false,
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    };
    await db.put('tasks', task);
    closeSheet(true);
    toast(existing ? `“${name}” updated` : `“${name}” added`);
    await refresh();
    badge();
  }, 'Could not save that task');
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
  }, 'Could not save that check-in');
}

export async function completeCare(taskId, pigId, date = todayISO()) {
  const res = await logCare(taskId, pigId, date);
  if (!res) return;
  const day = res.date === todayISO() ? 'today' : fmtDate(res.date);
  toast(`${res.task.name} — done ${day}`, {
    action: 'Undo',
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
    if (!rows.length) { toast('Nothing is due for this task'); return; }
    const created = [];
    for (const row of rows) {
      const log = { id: uid(), taskId, pigId: row.pigId || null, date: todayISO(), createdAt: new Date().toISOString() };
      await db.put('logs', log);
      created.push(log.id);
    }
    await refreshCare(taskId);
    badge();
    toast(`${task.name} — done for ${plural(rows.length, 'pig', 'pigs')}`, {
      action: 'Undo',
      timeout: 5000,
      onAction: async () => {
        await guarded(async () => {
          for (const id of created) await db.del('logs', id);
          await refreshCare(taskId);
          badge();
          toast('Check-ins undone');
        }, 'Could not undo those check-ins');
      },
    });
  }, 'Could not save those check-ins');
}

export async function skipCare(taskId, pigId) {
  const res = await logCare(taskId, pigId, todayISO(), true);
  if (res) toast(`${res.task.name} — skipped this time`);
}

export async function undoLast(taskId, pigId) {
  await guarded(async () => {
    const logs = await db.byIndex('logs', 'taskId', taskId);
    const mine = logs.filter((l) => (l.pigId || null) === (pigId || null));
    if (!mine.length) { toast('Nothing to undo for this task'); return; }
    mine.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
    const last = mine[0];
    await db.del('logs', last.id);
    const row = await careRowFor(taskId, pigId || null);
    if (row) updateCareRowEl(row);
    badge();
    toast('Last check-in undone');
  }, 'Could not undo that check-in');
}

export async function careMenu(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  const row = await careRowFor(taskId, pigId || null);
  const who = row && row.pigName ? ` · ${esc(row.pigName)}` : '';
  openSheet(`${sheetHeadLocal(`${task.name}${who}`)}
    <div class="menu-list">
      <button type="button" class="menu-item" data-action="care-done" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">Done today</button>
      <button type="button" class="menu-item" data-action="care-date" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">Done on another date…</button>
      <button type="button" class="menu-item" data-action="care-skip" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">Skip this time</button>
      <button type="button" class="menu-item" data-action="care-undo" data-task="${esc(taskId)}" data-pig="${esc(pigId || '')}">Undo last done</button>
      <button type="button" class="menu-item" data-action="edit-task" data-task="${esc(taskId)}">Edit this task…</button>
    </div>
    <p class="tiny muted mt-10">${row && row.last ? `Last done ${esc(row.last.date)}` : 'No check-in yet'} · ${esc(everyLabel(task.every))}</p>`, task.name);
}

function sheetHeadLocal(title) {
  return `<div class="sheet-head"><h2>${title}</h2><button class="sheet-close" type="button" data-action="close-sheet" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
}

export async function careDateForm(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  openSheet(`${sheetHeadLocal('Done on another date')}
    <form data-form="care-date" data-id="${esc(taskId)}" data-pig="${esc(pigId || '')}" novalidate>
      <p class="tiny muted mb-10">Which day did you do “${esc(task.name)}”?</p>
      <div class="field"><label for="care-date-input">Date</label>
        <input id="care-date-input" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
      <div class="btn-row"><button class="btn block" type="submit">Save check-in</button></div>
    </form>`, 'Done on another date');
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
    toast(task.paused ? `“${task.name}” paused` : `“${task.name}” resumed`);
    await refresh(); badge();
  }, 'Could not update that task');
}

export async function toggleTaskArchive(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    task.archivedAt = task.archivedAt ? null : new Date().toISOString();
    await db.put('tasks', task);
    closeSheet(true);
    toast(task.archivedAt ? `“${task.name}” archived` : `“${task.name}” is back`);
    await refresh(); badge();
  }, 'Could not archive that task');
}

export async function deleteTask(taskId) {
  await guarded(async () => {
    const task = await db.get('tasks', taskId);
    if (!task) return;
    const logs = await db.byIndex('logs', 'taskId', taskId);
    const choice = await confirmSheet({
      title: `Delete “${task.name}”?`,
      body: `<p>${logs.length ? `${logs.length} past check-in${logs.length === 1 ? '' : 's'} exist for this task.` : 'This task has no check-ins.'}</p><p class="tiny muted">Keep the history to preserve the PDF and past logs; delete it to remove them too.</p>`,
      okLabel: 'Delete everything',
      danger: true,
      extra: logs.length ? { label: 'Delete, keep history', value: 'keep' } : null,
      cancelLabel: 'Cancel',
    });
    if (choice === null || choice === false) return;
    const keep = choice === 'keep';
    await db.transaction(['tasks', 'logs'], 'readwrite', (s) => {
      s.tasks.delete(taskId);
      if (!keep) logs.forEach((l) => s.logs.delete(l.id));
    });
    closeSheet(true);
    toast(keep ? 'Task deleted, history kept' : 'Task deleted');
    await refresh(); badge();
  }, 'Could not delete that task');
}

/* ------------------------------------------------------------------ */
/* symptoms (dossiers + dated check-ins)                               */
/* ------------------------------------------------------------------ */
export async function openSymptomForm(pigId = '') {
  const pigs = await getPigs();
  if (!pigs.length) { toast('Add a pig first'); return; }
  openSheet(symptomFormHTML(pigId || pigs[0].id, pigs), 'New symptom');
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
    if (!title) { toast('Add a short title'); return; }
    const date = String(fd.get('date') || todayISO());
    if (!isValidISODate(date)) { toast('Pick a valid start date'); return; }
    if (!existing) {
      const pigId = String(fd.get('pigId') || '');
      if (!pigId) { toast('Pick a pig'); return; }
      const files = Array.from((form.querySelector('input[name=photos]') || {}).files || []);
      if (!files.length) { toast('Add at least one photo'); return; }
      if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
      const entry = {
        id: uid(), pigId, title, status: 'open', startDate: date, date,
        resolvedAt: null, createdAt: new Date().toISOString(),
      };
      const checkins = [];
      for (const file of files.slice(0, 12)) {
        checkins.push({ id: uid(), symptomId: entry.id, takenAt: date, note: String(fd.get('note') || '').trim(), blob: await compressImage(file, 1200, 0.82), createdAt: new Date().toISOString() });
      }
      await db.transaction(['symptoms', 'photos'], 'readwrite', (s) => {
        s.symptoms.put(entry);
        checkins.forEach((c) => s.photos.put(c));
      });
      closeSheet(true);
      toast('Symptom dossier saved');
      location.hash = `#/symptom/${entry.id}`;
      await refresh();
      return;
    }
    existing.title = title;
    existing.startDate = date;
    existing.date = date;
    await db.put('symptoms', existing);
    closeSheet(true);
    toast('Dossier updated');
    await refresh();
  }, 'Could not save that symptom');
}

export async function openCheckinForm(symptomId) {
  const symptom = await db.get('symptoms', symptomId);
  if (!symptom) return;
  openSheet(checkinFormHTML(symptom), 'Add a check-in');
}

export async function saveCheckin(form) {
  const symptomId = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const fd = new FormData(form);
    const date = String(fd.get('date') || todayISO());
    if (!isValidISODate(date)) { toast('Pick a valid date'); return; }
    const file = (form.querySelector('input[name=photo]') || {}).files?.[0];
    if (!file) { toast('Add a photo for this check-in'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const blob = await compressImage(file, 1200, 0.82);
    await db.put('photos', {
      id: uid(), symptomId, takenAt: date,
      note: String(fd.get('note') || '').trim(),
      blob, createdAt: new Date().toISOString(),
    });
    closeSheet(true);
    toast('Check-in added');
    await refresh();
  }, 'Could not save that check-in');
}

export async function deleteCheckin(photoId, symptomId) {
  const ok = await confirmSheet({
    title: 'Delete this check-in?',
    body: '<p>The photo and its note are removed. The rest of the dossier stays.</p>',
    okLabel: 'Delete check-in',
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await db.del('photos', photoId);
    toast('Check-in deleted');
    await refresh();
  }, 'Could not delete that check-in');
}

export async function toggleSymptomStatus(symptomId) {
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const resolved = symptom.status !== 'resolved';
    symptom.status = resolved ? 'resolved' : 'open';
    symptom.resolvedAt = resolved ? new Date().toISOString() : null;
    await db.put('symptoms', symptom);
    toast(resolved ? 'Marked as resolved' : 'Reopened');
    await refresh();
  }, 'Could not update that dossier');
}

export async function deleteSymptom(symptomId) {
  await guarded(async () => {
    const symptom = await db.get('symptoms', symptomId);
    if (!symptom) return;
    const photos = await db.byIndex('photos', 'symptomId', symptomId);
    const ok = await confirmSheet({
      title: `Delete “${symptom.title}”?`,
      body: `<p>This dossier and its ${photos.length} photo${photos.length === 1 ? '' : 's'} are removed from this device.</p>`,
      okLabel: 'Delete dossier',
      danger: true,
    });
    if (!ok) return;
    await db.transaction(['symptoms', 'photos'], 'readwrite', (s) => {
      s.symptoms.delete(symptomId);
      photos.forEach((p) => s.photos.delete(p.id));
    });
    closeSheet(true);
    toast('Dossier deleted');
    location.hash = `#/pig/${symptom.pigId}/photos`;
    await refresh();
  }, 'Could not delete that dossier');
}

/* ------------------------------------------------------------------ */
/* visits                                                              */
/* ------------------------------------------------------------------ */
export async function openVisitForm(pigId = '') {
  const pigs = await getPigs();
  if (!pigs.length) { toast('Add a pig first'); return; }
  openSheet(visitFormHTML(pigId || pigs[0].id, pigs), 'Vet visit');
}

export async function editVisit(visitId) {
  const [visit, pigs] = await Promise.all([db.get('visits', visitId), getPigs()]);
  if (!visit) return;
  openSheet(visitFormHTML(visit.pigId, pigs, visit), 'Edit vet visit');
}

export async function saveVisit(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  const btn = form.querySelector('[type=submit]');
  await guarded(async () => {
    const existing = id ? await db.get('visits', id) : null;
    const pigId = String(fd.get('pigId') || '');
    const reason = String(fd.get('reason') || '').trim();
    if (!pigId) { toast('Pick a pig'); return; }
    if (!reason) { toast('Add a reason'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const file = form.querySelector('input[name=invoice]').files[0];
    const invoice = file ? await compressImage(file, 1200, 0.8) : (existing ? existing.invoice : null);
    await db.put('visits', {
      id: existing ? existing.id : uid(),
      pigId,
      date: String(fd.get('date') || todayISO()),
      reason,
      treatment: String(fd.get('treatment') || '').trim(),
      cost: Number(fd.get('cost') || 0) || 0,
      invoice: invoice || null,
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
    });
    closeSheet(true);
    toast(existing ? 'Visit updated' : 'Vet visit saved');
    await refresh();
  }, 'Could not save that visit');
}

export async function deleteVisit(visitId, pigId) {
  const ok = await confirmSheet({
    title: 'Delete this visit?',
    body: '<p>The visit, its cost and its invoice photo are removed.</p>',
    okLabel: 'Delete visit',
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await db.del('visits', visitId);
    closeSheet(true);
    toast('Visit deleted');
    await refresh();
  }, 'Could not delete that visit');
}

/* ------------------------------------------------------------------ */
/* weigh-in                                                            */
/* ------------------------------------------------------------------ */
export async function saveWeight(pigId) {
  const input = document.getElementById('grams');
  if (!input) return;
  const grams = Number(input.value);
  if (!input.value || !Number.isFinite(grams) || grams < 50 || grams > 3000) {
    toast('Enter a weight between 50 and 3000 g');
    input.focus();
    return;
  }
  const dateInput = document.getElementById('weigh-date');
  const at = (dateInput && dateInput.value) || todayISO();
  const pig = await db.get('pigs', pigId);
  if (!pig) return;

  const points = (await db.byIndex('weights', 'pigId', pigId)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const risk = weightGuard(points, Math.round(grams));
  if (risk) {
    const ok = await confirmSheet({
      title: 'Check the scale',
      body: `<p>That's <b>${Math.round(risk.pct)} %</b> off ${esc(pig.name)}'s last weigh-in — check the scale. Save anyway?</p>
        <p class="tiny muted">Last reading: ${Math.round(risk.prev.grams)} g on ${esc(risk.prev.at)}.</p>`,
      okLabel: 'Save anyway',
      cancelLabel: 'Let me re-weigh',
    });
    if (!ok) { input.focus(); input.select(); return; }
  }

  const saved = await guarded(async () => {
    const weight = { id: uid(), pigId, grams: Math.round(grams), at, createdAt: new Date().toISOString() };
    await db.put('weights', weight);
    return weight;
  }, 'Could not save that weigh-in');
  if (!saved) return;

  input.value = '';
  input.focus();
  toast(`${Math.round(grams)} g saved for ${pig.name}`, {
    action: 'Undo',
    timeout: 5000,
    onAction: async () => {
      await guarded(async () => {
        await db.del('weights', saved.id);
        const box = document.getElementById('weigh-feedback');
        if (box) box.innerHTML = '';
        await renderWeighToday();
        const grams = document.getElementById('grams');
        if (grams) grams.focus({ preventScroll: true });
        emit('wheekly:badge');
        toast('Weigh-in removed');
      }, 'Could not remove that weigh-in');
    },
  });
  await renderWeighFeedback(pigId);
  await renderWeighToday();
  emit('wheekly:badge');
}

export async function editWeight(weightId) {
  const weight = await db.get('weights', weightId);
  if (!weight) return;
  const pig = await db.get('pigs', weight.pigId);
  if (!pig) return;
  openSheet(weightFormHTML(pig, weight), 'Edit weigh-in');
}

export async function saveWeightEdit(form) {
  const fd = new FormData(form);
  const id = String(form.dataset.id || '');
  await guarded(async () => {
    const weight = await db.get('weights', id);
    if (!weight) return;
    const grams = Number(fd.get('grams'));
    if (!Number.isFinite(grams) || grams < 50 || grams > 3000) { toast('Enter a weight between 50 and 3000 g'); return; }
    const at = String(fd.get('at') || weight.at);
    if (!isValidISODate(at)) { toast('Pick a valid date'); return; }
    weight.grams = Math.round(grams);
    weight.at = at;
    await db.put('weights', weight);
    closeSheet(true);
    toast('Weigh-in updated');
    await refresh();
  }, 'Could not update that weigh-in');
}

export async function deleteWeight(weightId) {
  await guarded(async () => {
    const weight = await db.get('weights', weightId);
    if (!weight) return;
    const ok = await confirmSheet({
      title: 'Delete this weigh-in?',
      body: `<p>${Math.round(weight.grams)} g on ${esc(weight.at)} will be removed. The rest of the history stays.</p>`,
      okLabel: 'Delete weigh-in',
      danger: true,
    });
    if (!ok) return;
    await db.del('weights', weightId);
    closeSheet(true);
    toast('Weigh-in deleted');
    await refresh();
  }, 'Could not delete that weigh-in');
}

/* ------------------------------------------------------------------ */
/* reset                                                               */
/* ------------------------------------------------------------------ */
export async function resetAll() {
  const ok = await confirmSheet({
    title: 'Erase all data?',
    body: '<p>Every pig, weight, care log, photo and visit on this device will be deleted. Export a backup first if you might want them back.</p>',
    okLabel: 'Erase everything',
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    for (const name of Object.keys(STORES)) await db.clear(name);
    await seedDefaults();
    toast('All data erased');
    location.hash = '#/';
    await refresh();
  }, 'Could not erase the data');
}
