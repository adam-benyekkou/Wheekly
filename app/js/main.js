/* Wheekly — main.js
   Boot, router and event wiring. */
import { dbOpen, seedDefaults, careRows, getPigs, invalidateCareCache, recentWeightsByPig } from './db.js';
import { stampDay, everyTitle, isValidFrequencyInput, groupCareRows, attentionGroups, treatmentRecap, visitConcerns } from './model.js';
import { $, $$, icon, toast, closeSheet, trapSheetTab, revokeUrls, compressImage, blobURL, emit, on, leaveSheetForReload } from './ui.js';
import { viewHome } from './views/home.js';
import { viewPigs } from './views/pigs.js';
import { viewPig } from './views/pig.js';
import { viewPigPhotos, viewSymptom } from './views/photos.js';
import { viewWeigh, renderWeighToday, refreshWeigh, choosePig, selectedWeighPig } from './views/weigh.js';
import { viewCare, toggleCareGroup } from './views/care.js';
import { viewVet, applyVetFilter, expandVetYear } from './views/vet.js';
import { viewSettings, refreshLastExport } from './views/settings.js';
import * as actions from './actions.js';
import { exportBackup, exportPackage, importBackup } from './backup.js';
import { exportPigPdf, exportVetPdf } from './pdf.js';
import { reportError } from './ui.js';
import { setTheme } from './theme.js';
import { setCurrency, setDensity, getCalendarPrefs, setCalendarPrefs } from './prefs.js';
import { promptInstall } from './install.js';
import { enableNotifs, disableNotifs, runCareReminders, detectNotifSupport } from './notify.js';
import { shouldAnnounceUpdate } from './update.js';
import { t, setLang, applyLang, getLocale, localeTag } from './i18n/index.js';

const viewEl = () => $('#view');

export function parseRoute() {
  const raw = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  return raw.split('/').filter(Boolean);
}

/** Translate the static shell (tab bar, skip link, aria labels). */
export function applyStaticI18n() {
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  applyLang(getLocale());
}

/** Live recap under the frequency fields: "Tous les 10 jours", "Chaque jour". */
function refreshEveryHint(form) {
  if (!form) return;
  const hint = form.querySelector('#task-every-hint');
  const n = form.querySelector('#task-n');
  const unit = form.querySelector('#task-unit');
  if (!hint || !n) return;
  hint.textContent = isValidFrequencyInput(n.value)
    ? everyTitle({ n: Number(n.value), unit: unit ? unit.value : 'day' })
    : t('form.task.freq_error');
}

/** Live recap under the treatment fields: "Pendant 10 jours, jusqu'au 12 déc." */
function refreshTreatmentRecap(form) {
  if (!form || form.dataset.form !== 'treatment') return;
  const recap = form.querySelector('#treat-recap');
  const hint = form.querySelector('#treat-remind-hint');
  const perDay = Number((form.querySelector('#treat-per-day') || {}).value || 0);
  if (hint) hint.textContent = t(perDay > 1 ? 'form.treatment.remind_multi' : 'form.treatment.remind_hint');
  if (!recap) return;
  recap.textContent = treatmentRecap({
    startDate: (form.querySelector('#treat-start') || {}).value,
    endDate: (form.querySelector('#treat-end') || {}).value,
    durationDays: (form.querySelector('#treat-days') || {}).value,
  });
}

/** Show the concern picker only when exactly one Chon is in scope. */
function refreshTaskConcerns(form) {
  const field = form.querySelector('#task-concern-field');
  if (!field) return;
  const scope = form.querySelector('input[name=scope]:checked');
  const checked = [...form.querySelectorAll('input[name=pigIds]:checked')].map((el) => el.value);
  const single = scope && scope.value === 'pigs' && checked.length === 1 ? checked[0] : '';
  field.hidden = !single;
  for (const group of field.querySelectorAll('[data-concern-group]')) {
    const on = group.dataset.concernGroup === single;
    group.hidden = !on;
    for (const input of group.querySelectorAll('input[name=concernId]')) input.disabled = !on;
    if (on && !group.querySelector('input[name=concernId]:checked')) {
      const none = group.querySelector('input[name=concernId][value=""]');
      if (none) none.checked = true;
    }
  }
}

/** Follow the chosen Chon: the visit sheet lists that Chon's own concerns. */
function refreshVisitConcerns(form) {
  /* Both sheets read the same `data-concerns` list; only the select differs. */
  const select = form.querySelector(`#${form.dataset.concernSelect || 'visit-concern'}`);
  if (!select) return;
  const radio = form.querySelector('input[name=pigId]:checked');
  const pigId = radio ? radio.value : form.dataset.pig;
  let all = [];
  try { all = JSON.parse(form.dataset.concerns || '[]'); } catch { all = []; }
  const previous = select.value;
  const mine = visitConcerns(all, pigId);
  select.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = t('form.visit.no_concern');
  select.appendChild(none);
  for (const c of mine) {
    const option = document.createElement('option');
    option.value = c.id;
    option.textContent = c.status === 'resolved' ? `${c.title} · ${t('care.pill.resolved')}` : c.title;
    select.appendChild(option);
  }
  select.value = mine.some((c) => c.id === previous) ? previous : '';
}

export async function route() {
  /* Changing screen drops an earlier "Annuler": it belonged to the screen
     the deletion happened on. */
  actions.undoOnNavigate();
  closeSheet();
  revokeUrls();
  const parts = parseRoute();
  let html = '';
  let tab = 'home';
  try {
    switch (parts[0]) {
      case undefined: html = await viewHome(); tab = 'home'; break;
      case 'pigs': html = await viewPigs(); tab = 'pigs'; break;
      case 'pig':
        if (parts[2] === 'photos') { html = await viewPigPhotos(parts[1]); tab = 'pigs'; }
        else { html = await viewPig(parts[1]); tab = 'pigs'; }
        break;
      case 'weigh': html = await viewWeigh(); tab = 'weigh'; break;
      case 'care': html = await viewCare(); tab = 'care'; break;
      case 'vet': html = await viewVet(); tab = 'vet'; break;
      case 'symptom': html = await viewSymptom(parts[1]); tab = 'pigs'; break;
      case 'settings': html = await viewSettings(); tab = 'settings'; break;
      default: html = await viewHome(); tab = 'home';
    }
  } catch (err) {
    console.error(err);
    html = `<div class="empty"><span class="empty-art">${icon('alert')}</span>${t('app.load_error')}<br><small>${String(err.message || err).replace(/[<>&]/g, '')}</small></div>`;
  }
  viewEl().dataset.route = parts[0] || 'home';
  viewEl().innerHTML = html;
  const dateEl = $('#topbar-date');
  if (dateEl) {
    dateEl.textContent = new Date().toLocaleDateString(localeTag(), { weekday: 'short', day: 'numeric', month: 'short' });
  }
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  /* Settings live behind the gear: on their own screen it would point at the
     page already open. */
  const cog = $('#settings-cog');
  if (cog) cog.hidden = parts[0] === 'settings';
  window.scrollTo({ top: 0 });
  /* Announce the new view and move the reading position to it. */
  const headingEl = viewEl().querySelector('h1');
  const announcer = document.getElementById('view-announcer');
  if (announcer) announcer.textContent = headingEl ? headingEl.textContent.trim() : '';
  viewEl().focus({ preventScroll: true });
  refreshBadge();
  refreshTabs();
  if (parts[0] === 'weigh') {
    renderWeighToday();
    const grams = $('#grams');
    if (grams) grams.focus({ preventScroll: true });
  }
}

export async function refreshBadge() {
  const badge = $('#care-badge');
  if (!badge) return;
  try {
    const pigs = await getPigs();
    if (!pigs.length) { badge.hidden = true; return; }
    const rows = await careRows();
    /* One unit everywhere: the badge counts care *groups* (one line each),
       exactly like Today's counter, never the per-pig rows. */
    const groups = attentionGroups(groupCareRows(rows.filter((r) => !r.task.archivedAt)));
    const n = groups.length;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.hidden = n === 0;
  } catch { badge.hidden = true; }
}

/**
 * Before the first pig, Weigh and Care have nowhere to go: dim the two tabs,
 * mark them aria-disabled and send a tap to the "Add your first pig" sheet.
 */
export async function refreshTabs() {
  let empty = false;
  try { empty = !(await getPigs()).length; } catch { empty = false; }
  $$('.tabbar a[data-tab="weigh"], .tabbar a[data-tab="care"]').forEach((a) => {
    a.classList.toggle('tab-disabled', empty);
    a.setAttribute('aria-disabled', String(empty));
    if (empty) a.title = t('app.tab_needs_pig');
    else a.removeAttribute('title');
  });
}

/* ------------------------------------------------------------------ */
/* events                                                              */
/* ------------------------------------------------------------------ */
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('.tabbar a[data-tab]');
  if (!tab || tab.getAttribute('aria-disabled') !== 'true') return;
  e.preventDefault();
  await actions.openPigForm();
}, true);

document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset;
  try {
    switch (action) {
      case 'close-sheet': closeSheet(); return;
      case 'open-settings': location.hash = '#/settings'; return;
      case 'settings-back': {
        /* Browser back is the same gesture: the gear pushed a hash route. */
        if (history.length > 1) history.back();
        else location.hash = '#/';
        return;
      }
      case 'reload-app': location.reload(); return;
      case 'retry-db': closeSheet(true); await boot(); return;
      case 'open-pig-form': e.preventDefault(); await actions.openPigForm(); return;
      case 'edit-pig': await actions.openPigForm(id.pig); return;
      case 'delete-pig': await actions.deletePig(id.pig); return;
      case 'open-task-form': await actions.openTaskForm('', id.pig || '', id.concern || ''); return;
      case 'edit-task': await actions.openTaskForm(id.task); return;
      case 'toggle-task-pause': await actions.toggleTaskPause(id.task); return;
      case 'toggle-task-archive': await actions.toggleTaskArchive(id.task); return;
      case 'delete-task': await actions.deleteTask(id.task); return;
      case 'care-menu': await actions.careMenu(id.task, id.pig || null); return;
      case 'care-done': closeSheet(); await actions.completeCare(id.task, id.pig || null); return;
      case 'care-date': await actions.careDateForm(id.task, id.pig || null); return;
      case 'care-skip': closeSheet(); await actions.skipCare(id.task, id.pig || null); return;
      case 'care-undo': closeSheet(); await actions.undoLast(id.task, id.pig || null); return;
      case 'complete-care': {
        target.classList.add('done');
        /* Let the circle fill before the row recomposes in place. */
        await new Promise((r) => setTimeout(r, 180));
        await actions.completeCare(id.task, id.pig || null);
        return;
      }
      case 'complete-care-group': await actions.completeCareGroup(id.task); return;
      case 'toggle-care-group': {
        const block = target.closest('[data-group-block]');
        await toggleCareGroup(block, target);
        return;
      }
      case 'open-symptom-form': await actions.openSymptomForm(id.pig || ''); return;
      case 'open-treatment-form': await actions.openTreatmentForm(id.pig || '', id.symptom || ''); return;
      case 'edit-treatment': await actions.openTreatmentForm('', '', id.treatment); return;
      case 'toggle-treatment': await actions.toggleTreatmentDone(id.treatment); return;
      case 'delete-treatment': await actions.deleteTreatment(id.treatment); return;
      case 'edit-symptom': await actions.editSymptom(id.symptom); return;
      case 'add-checkin': await actions.openCheckinForm(id.symptom); return;
      case 'delete-checkin': await actions.deleteCheckin(id.photo, id.symptom); return;
      case 'toggle-symptom': await actions.toggleSymptomStatus(id.symptom); return;
      case 'delete-symptom': await actions.deleteSymptom(id.symptom); return;
      case 'open-visit-form': closeSheet(); await actions.openVisitForm(id.pig || '', id.concern || ''); return;
      case 'edit-visit': await actions.editVisit(id.visit); return;
      case 'delete-visit': await actions.deleteVisit(id.visit, id.pig); return;
      case 'open-add-veto-sheet': actions.openAddVetoSheet(id.pig || ''); return;
      case 'add-appointment': closeSheet(); await actions.openAppointmentForm(id.pig || ''); return;
      case 'edit-appointment': await actions.openAppointmentForm('', id.appointment); return;
      case 'appointment-date': closeSheet(); await actions.setAppointmentDate(id.appointment); return;
      case 'appointment-to-visit': closeSheet(); await actions.appointmentToVisit(id.appointment); return;
      case 'cancel-appointment': await actions.cancelAppointment(id.appointment); return;
      case 'delete-appointment': await actions.deleteAppointment(id.appointment); return;
      case 'calendar-appointment': closeSheet(); await actions.exportAppointmentCalendar(id.appointment); return;
      case 'dose-add': await actions.recordDose(id.treatment); return;
      case 'dose-undo': await actions.undoDose(id.treatment); return;
      case 'edit-weight': await actions.editWeight(id.weight); return;
      case 'save-weight': await actions.saveWeight(id.pig || selectedWeighPig()); return;
      case 'delete-weight': await actions.deleteWeight(id.weight); return;
      case 'export-pdf': await exportPigPdf(id.pig); return;
      case 'export-vet-pdf': await exportVetPdf(); return;
      case 'vet-filter': await applyVetFilter(id.pig || ''); return;
      case 'toggle-vet-year': await expandVetYear(target.dataset.year || ''); return;
      case 'more-vet-year': await expandVetYear(target.dataset.year || '', { full: true }); return;
      case 'export-package': {
        const outcome = await exportPackage();
        if (outcome === 'shared' || outcome === 'downloaded') refreshLastExport();
        return;
      }
      case 'export-backup': await exportBackup(); return;
      case 'export-calendar': await actions.exportCalendar(); return;
      case 'calendar-task': closeSheet(); await actions.exportTaskCalendar(id.task); return;
      case 'calendar-treatment': await actions.exportTreatmentCalendar(id.treatment); return;
      case 'snooze-backup': {
        try { localStorage.setItem('wheekly.backupSnooze', stampDay()); } catch { /* storage blocked */ }
        toast(t('home.backup_ok'));
        await route();
        return;
      }
      case 'request-persist': {
        const granted = await requestPersistentStorage();
        toast(t(granted ? 'settings.storage_granted' : 'settings.storage_denied'));
        await route();
        return;
      }
      case 'install-app': {
        const outcome = await promptInstall();
        if (outcome === 'accepted') await route();
        return;
      }
      case 'pick-import': $('#import-file').click(); return;
      case 'reset-data': await actions.resetAll(); return;
      case 'set-palette': setTheme({ palette: id.palette }); await route(); return;
      case 'set-density': setDensity(id.density); await route(); return;
      case 'set-lang': {
        const lang = setLang(id.lang);
        applyStaticI18n();
        closeSheet();
        await route();
        toast(t('toast.lang_changed', { lang: t('settings.lang.' + (id.lang === 'system' ? 'system' : lang)) }));
        return;
      }
      case 'use-accent': {
        const picker = $('#accent-color');
        if (picker) setTheme({ palette: 'custom', custom: picker.value });
        await route();
        return;
      }
      default: return;
    }
  } catch (err) {
    reportError(err, t('error.action'));
  }
});

document.addEventListener('click', (e) => {
  /* A tap on a pig only selects it — the save button is the one write. */
  const btn = e.target.closest('[data-weigh-pig]');
  if (btn) choosePig(btn.dataset.weighPig).catch((err) => reportError(err, t('error.generic')));
});

document.addEventListener('change', async (e) => {
  const input = e.target;
  /* Reminders: the permission is asked here, at the moment of the choice, and
     nowhere else. A refusal leaves the toggle off and says why. */
  /* `data-notif-toggle` is a boolean attribute: its value is '' and only the
     key's presence means "this is the reminder switch". */
  if (input.dataset && 'notifToggle' in input.dataset) {
    const wanted = input.checked;
    input.disabled = true;
    try {
      let on = false;
      if (wanted) {
        const outcome = await enableNotifs();
        on = outcome.enabled === true;
        if (on) toast(t('notif.on'));
        else toast(t(outcome.outcome === 'denied' ? 'notif.denied' : 'notif.unsupported'));
      } else {
        on = disableNotifs().enabled;
        toast(t('notif.off'));
      }
      input.checked = on;
      /* Turning them on right after a due task: say it now, not tomorrow. */
      if (on) await runNotifSweep();
    } finally {
      input.disabled = false;
    }
    const y = window.scrollY;
    await route();
    window.scrollTo(0, y);
    return;
  }
  if (input.dataset && input.dataset.calendar) {
    const prefs = getCalendarPrefs();
    prefs[input.dataset.calendar] = input.checked;
    setCalendarPrefs(prefs);
    const y = window.scrollY;
    await route();
    window.scrollTo(0, y);
    return;
  }
  if ((input.id === 'task-n' || input.id === 'task-unit') && input.form && input.form.dataset.form === 'task') {
    refreshEveryHint(input.form);
    return;
  }
  if (input.form && input.form.dataset.form === 'treatment'
    && ['treat-start', 'treat-end', 'treat-days', 'treat-per-day'].includes(input.id)) {
    refreshTreatmentRecap(input.form);
    return;
  }
  if (input.name === 'scope' && input.closest('form[data-form=task]')) {
    const block = document.getElementById('task-pigs-block');
    if (block) block.hidden = input.value === 'household';
    refreshTaskConcerns(input.form);
    return;
  }
  if (input.name === 'pigIds' && input.closest('form[data-form=task]')) {
    refreshTaskConcerns(input.form);
    return;
  }
  if (input.name === 'pigId' && input.form && ['visit', 'appointment'].includes(input.form.dataset.form)) {
    refreshVisitConcerns(input.form);
    return;
  }
  /* "Date inconnue": the date input goes quiet, never holding a false date. */
  if (input.name === 'noDate') {
    const date = document.getElementById('appt-date');
    const time = document.getElementById('appt-time');
    for (const el of [date, time]) {
      if (!el) continue;
      el.disabled = input.checked;
      if (input.checked) el.value = '';
    }
    return;
  }
  if (input.name === 'birthUnknown') {
    const date = document.getElementById('pig-birth');
    if (date) {
      date.disabled = input.checked;
      if (input.checked) date.value = '';
    }
    return;
  }
  if (input.id === 'currency-select') {
    const code = setCurrency(input.value);
    toast(t('toast.currency', { code }));
    return;
  }
  if (input.id === 'import-file' && input.files && input.files[0]) {
    await importBackup(input.files[0]);
    input.value = '';
    return;
  }
  if (input.type === 'file' && input.dataset.preview) {
    const holder = document.getElementById(input.dataset.preview);
    if (!holder) return;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    if (files.length === 1) {
      try {
        const blob = await compressImage(files[0], 900, 0.82);
        holder.innerHTML = `<img src="${blobURL(blob)}" alt="">`;
      } catch { toast(t('toast.photo_unreadable')); }
    } else {
      holder.innerHTML = '';
      for (const f of files.slice(0, 4)) {
        try {
          const blob = await compressImage(f, 500, 0.7);
          const d = document.createElement('span');
          d.className = 'thumb';
          d.innerHTML = `<img src="${blobURL(blob)}" alt="">`;
          holder.appendChild(d);
        } catch {}
      }
      if (files.length > 4) holder.insertAdjacentHTML('beforeend', `<span class="tiny muted">+${files.length - 4}</span>`);
    }
  }
});

document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'accent-color') setTheme({ palette: 'custom', custom: e.target.value });
  if (e.target && e.target.id === 'task-n' && e.target.form) refreshEveryHint(e.target.form);
  if (e.target && ['treat-start', 'treat-end', 'treat-days'].includes(e.target.id) && e.target.form) refreshTreatmentRecap(e.target.form);
});

document.addEventListener('keydown', (e) => {
  if (trapSheetTab(e)) return;
  if (e.key === 'Escape') closeSheet();
  /* SVG points and other non-button controls with data-action answer Enter and Space. */
  if (e.key === 'Enter' || e.key === ' ') {
    const el = e.target.closest && e.target.closest('[data-action]:not(button):not(a)');
    if (el) { e.preventDefault(); el.click(); }
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  try {
    if (kind === 'pig') return await actions.savePig(form);
    if (kind === 'task') return await actions.saveTask(form);
    if (kind === 'symptom') return await actions.saveSymptom(form);
    if (kind === 'treatment') return await actions.saveTreatment(form);
    if (kind === 'checkin') return await actions.saveCheckin(form);
    if (kind === 'visit') return await actions.saveVisit(form);
    if (kind === 'appointment') return await actions.saveAppointment(form);
    if (kind === 'weight') return await actions.saveWeightEdit(form);
    if (kind === 'care-date') return await actions.saveCareDate(form);
  } catch (err) {
    reportError(err, t('error.form'));
  }
});

on('wheekly:refresh', () => route());
on('wheekly:badge', () => refreshBadge());
/* Back to the foreground: the day may have turned, a care task may be due.
   Same sweep, same one-per-day rule, so nothing repeats. */
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') runNotifSweep().catch(() => {});
  });
}

/* Another tab wrote: redraw once the user is not filling a sheet, so an open
   form is never wiped under their fingers. Writes merge fields (db.patch), so
   this refresh shows both tabs' edits instead of one overwriting the other. */
let staleFromOtherTab = false;
let otherTabTimer = null;
function otherTabWrote() {
  invalidateCareCache();
  const root = document.getElementById('modal-root');
  if (root && root.classList.contains('open')) { staleFromOtherTab = true; return; }
  clearTimeout(otherTabTimer);
  otherTabTimer = setTimeout(() => route().catch(() => {}), 120);
}
on('wheekly:sheet-closed', () => {
  if (!staleFromOtherTab) return;
  staleFromOtherTab = false;
  route().catch(() => {});
});
if (typeof BroadcastChannel !== 'undefined') {
  const channel = new BroadcastChannel('wheekly');
  channel.onmessage = (event) => {
    if (event && event.data && event.data.type === 'write') otherTabWrote();
  };
}
/* The install prompt can arrive after Settings was drawn: redraw that one
   screen so the discreet Install row appears where it belongs. */
on('wheekly:installable', () => { if (parseRoute()[0] === 'settings') route(); });

/* ------------------------------------------------------------------ */
/* local care reminders                                                */
/* ------------------------------------------------------------------ */
/* One sweep = read the care model, show what is due and not yet announced
   today, stamp it. Runs at start, on returning to the foreground, and right
   after the Settings toggle is turned on. Silent by design: a refused
   notification must never reach the person as an app error. */
let notifSweepRunning = false;
export async function runNotifSweep() {
  if (notifSweepRunning) return;
  notifSweepRunning = true;
  try {
    if (detectNotifSupport().state !== 'ok') return;
    const rows = await careRows();
    const groups = attentionGroups(groupCareRows(rows.filter((r) => !r.task.archivedAt)));
    const registration = navigator.serviceWorker
      ? await navigator.serviceWorker.getRegistration().catch(() => null)
      : null;
    await runCareReminders(groups, { registration, support: detectNotifSupport() });
  } catch { /* a reminder is a bonus, never a reason for the app to fail */ } finally {
    notifSweepRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
/** Ask the browser to protect the local database from automatic eviction. */
async function requestPersistentStorage() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return false;
    if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return false; }
}

/* One screen, one button: Retry calls this again and dbOpen() really reopens
   (db.js never keeps a rejected promise). No page reload needed. */
async function openDatabase() {
  try {
    await dbOpen();
    await seedDefaults();
    return true;
  } catch (err) {
    console.error('IndexedDB unavailable', err);
    viewEl().innerHTML = `<div class="empty mt-20"><span class="empty-art">${icon('alert')}</span>
      <p>${t('app.db_unavailable')}</p>
      <p class="tiny muted">${t('app.db_hint')}</p>
      <button class="btn mt-12" type="button" data-action="retry-db">${t('app.retry')}</button></div>`;
    return false;
  }
}

/* ---- start screen -------------------------------------------------- */
/* index.html paints #splash itself, before this module runs. It is removed the
   moment the first route is on screen. A start that was never really seen (a
   warm reload) goes without the fade, so it cannot blink; a long one fades out
   in 160 ms. The gate animation in that file keeps it hidden for the first
   120 ms, so a quick boot never flashes it at all. */
function dismissSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  const shownAt = Number(el.dataset.shownAt || 0);
  const visibleFor = shownAt ? performance.now() - shownAt : 0;
  el.style.opacity = getComputedStyle(el).opacity;
  el.classList.add('is-done');
  if (visibleFor < 90) { el.remove(); return; }
  requestAnimationFrame(() => { el.style.opacity = '0'; });
  setTimeout(() => el.remove(), 260);
}

const splashEl = document.getElementById('splash');
if (splashEl) {
  splashEl.addEventListener('animationstart', (event) => {
    if (event.animationName === 'splash-gate') splashEl.dataset.shownAt = String(performance.now());
  });
}
/* A database that never answers must not leave the start screen up for ever:
   after 12 s the shell is shown, where the Retry screen lives. */
setTimeout(dismissSplash, 12000);
/* theme-boot.js normally switches app.css on; this is the second chance if that
   file could not run (a stale cache, a blocked script). */
const cssLink = document.getElementById('app-css');
if (cssLink && cssLink.media !== 'all') cssLink.media = 'all';

let appStarted = false;
let swRegistered = false;
async function startApp() {
  if (!appStarted) {
    appStarted = true;
    window.addEventListener('hashchange', route);
    if (navigator.storage && navigator.storage.persist) {
      requestPersistentStorage().catch(() => {});
    }
  }
  await route();
  /* The first route is on screen: the start screen has done its job. This sits
     right after route(), before the weigh row and the background warm-up, so it
     never lingers on a slow phone. */
  dismissSplash();
  renderWeighToday();
  /* Warm the Home weight summary once the first screen is painted: the next
     navigation then never scans every weigh-in. */
  setTimeout(() => { recentWeightsByPig().catch(() => {}); }, 0);
  /* Once the first screen is up, and only if the person turned them on: the
     care tasks due today get their one quiet reminder. */
  setTimeout(() => { runNotifSweep().catch(() => {}); }, 400);
}

async function boot() {
  applyStaticI18n();
  if (!(await openDatabase())) { dismissSplash(); return; }
  await startApp();
  if (!swRegistered && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    swRegistered = true;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      /* A first visit has no controller: nothing to announce. A later visit
         with a new worker installed shows one discreet line; the reload only
         happens on tap, never under an open form. */
      const hadController = !!navigator.serviceWorker.controller;
      let reloading = false;
      const announce = () => {
        if (!shouldAnnounceUpdate({ hadController, waiting: reg.waiting })) return;
        if (document.getElementById('update-banner')) return;
        const el = document.createElement('div');
        el.id = 'update-banner';
        el.className = 'update-banner';
        el.setAttribute('role', 'status');
        const text = document.createElement('span');
        text.textContent = t('app.update_available');
        const btn = document.createElement('button');
        btn.className = 'btn sm';
        btn.type = 'button';
        btn.textContent = t('app.reload');
        btn.addEventListener('click', async () => {
          if (!(await leaveSheetForReload())) return;
          reloading = true;
          if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          else location.reload();
        });
        el.append(text, btn);
        document.body.appendChild(el);
      };
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) location.reload();
      });
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed') announce();
        });
      });
      if (reg.waiting) announce();
      reg.update().catch(() => {});
    }).catch((err) => console.warn('SW registration failed', err));
  }
}

window.addEventListener('unhandledrejection', (event) => {
  console.error('Wheekly unhandled rejection', event.reason);
});

boot().catch((err) => {
  console.error('Wheekly boot failed', err);
  dismissSplash();
});
