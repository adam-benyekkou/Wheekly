/* Wheekly — actions.js
   Every write goes through here. Views stay read-only. */
import { db, getPigs, seedDefaults, STORES } from './db.js';
import { esc } from './text.js';
import { toast, openSheet, closeSheet, compressImage, emit, uid, confirmSheet } from './ui.js';
import { pigFormHTML, taskFormHTML, symptomFormHTML, visitFormHTML } from './forms.js';
import { todayISO, everyFromDays } from './model.js';
import { renderWeighFeedback, renderWeighToday, refreshWeigh } from './views/weigh.js';

export const refresh = () => emit('wheekly:refresh');

/* ------------------------------------------------------------------ */
/* pigs                                                                */
/* ------------------------------------------------------------------ */
export async function openPigForm() {
  openSheet(pigFormHTML(), 'Add a pig');
}

export async function savePig(form) {
  const fd = new FormData(form);
  const name = String(fd.get('name') || '').trim();
  if (!name) { toast('Give the pig a name first'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const file = form.querySelector('input[name=photo]').files[0];
    const photo = file ? await compressImage(file, 900, 0.84) : null;
    const pig = {
      id: uid(), name,
      photo, birthdate: String(fd.get('birthdate') || '') || null,
      notes: String(fd.get('notes') || '').trim(),
      createdAt: new Date().toISOString(),
    };
    await db.put('pigs', pig);
    await extendDefaultsToPig(pig);
    closeSheet();
    toast(`${name} joined the herd`);
    if (location.hash.startsWith('#/weigh')) await refreshWeigh();
    else await refresh();
  } catch (err) {
    console.error(err);
    toast('Could not save that pig');
    btn.disabled = false; btn.textContent = 'Add pig';
  }
}

/** The three defaults follow every new pig (custom tasks keep their own scope). */
async function extendDefaultsToPig(pig) {
  const tasks = await db.all('tasks');
  const touched = tasks.filter((t) => t.isDefault && t.scope === 'pigs' && !t.archivedAt && !(t.pigIds || []).includes(pig.id));
  touched.forEach((t) => { t.pigIds = [...(t.pigIds || []), pig.id]; });
  if (touched.length) await db.putMany('tasks', touched);
}

/* ------------------------------------------------------------------ */
/* care                                                                */
/* ------------------------------------------------------------------ */
export async function openTaskForm() {
  openSheet(taskFormHTML(), 'New care task');
}

export async function completeCare(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  await db.put('logs', {
    id: uid(), taskId, pigId: pigId || null,
    date: todayISO(), createdAt: new Date().toISOString(),
  });
  toast(`${task.name} — done for today`);
  await refresh();
}

export async function saveTask(form) {
  const fd = new FormData(form);
  const name = String(fd.get('name') || '').trim();
  if (!name) { toast('Name the task first'); return; }
  const everyDays = Number(fd.get('everyDays')) || 7;
  const scope = fd.get('scope') === 'household' ? 'household' : 'pigs';
  const pigs = await getPigs();
  await db.put('tasks', {
    id: uid(), name,
    icon: scope === 'household' ? 'home' : 'heart',
    every: everyFromDays(everyDays), scope,
    pigIds: scope === 'pigs' ? pigs.map((p) => p.id) : [],
    startDate: todayISO(), paused: false, archivedAt: null,
    isDefault: false, createdAt: new Date().toISOString(),
  });
  closeSheet();
  toast(`“${name}” added`);
  await refresh();
}

/* ------------------------------------------------------------------ */
/* symptoms                                                            */
/* ------------------------------------------------------------------ */
export async function openSymptomForm(pigId = '') {
  const pigs = await getPigs();
  if (!pigs.length) { toast('Add a pig first'); return; }
  openSheet(symptomFormHTML(pigId || pigs[0].id, pigs), 'Symptom photo entry');
}

export async function saveSymptom(form) {
  const fd = new FormData(form);
  const pigId = String(fd.get('pigId') || '');
  const title = String(fd.get('title') || '').trim();
  const date = String(fd.get('date') || todayISO());
  if (!pigId) { toast('Pick a pig'); return; }
  if (!title) { toast('Add a short title'); return; }
  const files = Array.from((form.querySelector('input[name=photos]') || {}).files || []);
  if (!files.length) { toast('Add at least one photo'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const entry = { id: uid(), pigId, title, date, createdAt: new Date().toISOString() };
    await db.put('symptoms', entry);
    for (const file of files.slice(0, 12)) {
      try {
        const blob = await compressImage(file, 1200, 0.82);
        await db.put('photos', { id: uid(), symptomId: entry.id, takenAt: date, blob, createdAt: new Date().toISOString() });
      } catch (err) { console.warn('photo skipped', err); }
    }
    closeSheet();
    toast('Symptom entry saved');
    location.hash = `#/symptom/${entry.id}`;
    await refresh();
  } catch (err) {
    console.error(err);
    toast('Could not save that entry');
    btn.disabled = false; btn.textContent = 'Save entry';
  }
}

/* ------------------------------------------------------------------ */
/* visits                                                              */
/* ------------------------------------------------------------------ */
export async function openVisitForm(pigId = '') {
  const pigs = await getPigs();
  if (!pigs.length) { toast('Add a pig first'); return; }
  openSheet(visitFormHTML(pigId || pigs[0].id, pigs), 'Vet visit');
}

export async function saveVisit(form) {
  const fd = new FormData(form);
  const pigId = String(fd.get('pigId') || '');
  const reason = String(fd.get('reason') || '').trim();
  if (!pigId) { toast('Pick a pig'); return; }
  if (!reason) { toast('Add a reason'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const file = form.querySelector('input[name=invoice]').files[0];
    const invoice = file ? await compressImage(file, 1200, 0.8) : null;
    await db.put('visits', {
      id: uid(), pigId,
      date: String(fd.get('date') || todayISO()),
      reason,
      treatment: String(fd.get('treatment') || '').trim(),
      cost: Number(fd.get('cost') || 0) || 0,
      invoice,
      createdAt: new Date().toISOString(),
    });
    closeSheet();
    toast('Vet visit saved');
    await refresh();
  } catch (err) {
    console.error(err);
    toast('Could not save that visit');
    btn.disabled = false; btn.textContent = 'Save visit';
  }
}

/* ------------------------------------------------------------------ */
/* weigh-in                                                            */
/* ------------------------------------------------------------------ */
export async function saveWeight(pigId) {
  const input = document.getElementById('grams');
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
  await db.put('weights', {
    id: uid(), pigId, grams: Math.round(grams), at,
    createdAt: new Date().toISOString(),
  });
  input.value = '';
  input.focus();
  toast(`${Math.round(grams)} g saved for ${pig.name}`);
  await renderWeighFeedback(pigId);
  await renderWeighToday();
  emit('wheekly:badge');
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
  for (const name of Object.keys(STORES)) await db.clear(name);
  await seedDefaults();
  toast('All data erased');
  location.hash = '#/';
  await refresh();
}
