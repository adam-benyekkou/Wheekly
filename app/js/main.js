/* Wheekly — main.js
   Boot, router and event wiring. */
import { dbOpen, seedDefaults, careRows, getPigs } from './db.js';
import { $, $$, icon, toast, closeSheet, revokeUrls, compressImage, blobURL, emit, on, hideToast } from './ui.js';
import { viewHome } from './views/home.js';
import { viewPigs } from './views/pigs.js';
import { viewPig } from './views/pig.js';
import { viewPigPhotos, viewSymptom } from './views/photos.js';
import { viewWeigh, renderWeighToday, refreshWeigh } from './views/weigh.js';
import { viewCare } from './views/care.js';
import { viewSettings } from './views/settings.js';
import * as actions from './actions.js';
import { exportBackup, importBackup } from './backup.js';
import { exportPigPdf } from './pdf.js';

const viewEl = () => $('#view');

export function parseRoute() {
  const raw = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  return raw.split('/').filter(Boolean);
}

export async function route() {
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
      case 'symptom': html = await viewSymptom(parts[1]); tab = 'pigs'; break;
      case 'settings': html = await viewSettings(); tab = 'settings'; break;
      default: html = await viewHome(); tab = 'home';
    }
  } catch (err) {
    console.error(err);
    html = `<div class="empty"><span class="empty-art">${icon('alert')}</span>Something went wrong loading this page.<br><small>${String(err.message || err).replace(/[<>&]/g, '')}</small></div>`;
  }
  viewEl().innerHTML = html;
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  window.scrollTo({ top: 0 });
  refreshBadge();
  if (parts[0] === 'weigh') renderWeighToday();
}

export async function refreshBadge() {
  const badge = $('#care-badge');
  if (!badge) return;
  try {
    const pigs = await getPigs();
    if (!pigs.length) { badge.hidden = true; return; }
    const rows = await careRows();
    const n = rows.filter((r) => r.state !== 'upcoming' && r.state !== 'paused').length;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.hidden = n === 0;
  } catch { badge.hidden = true; }
}

/* ------------------------------------------------------------------ */
/* events                                                              */
/* ------------------------------------------------------------------ */
document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'close-sheet') { closeSheet(); return; }
  if (action === 'open-pig-form') { e.preventDefault(); await actions.openPigForm(); return; }
  if (action === 'open-task-form') { await actions.openTaskForm(); return; }
  if (action === 'open-symptom-form') { await actions.openSymptomForm(target.dataset.pig || ''); return; }
  if (action === 'open-visit-form') { await actions.openVisitForm(target.dataset.pig || ''); return; }
  if (action === 'complete-care') { await actions.completeCare(target.dataset.task, target.dataset.pig || null); return; }
  if (action === 'export-pdf') { await exportPigPdf(target.dataset.pig); return; }
  if (action === 'export-backup') { await exportBackup(); return; }
  if (action === 'pick-import') { $('#import-file').click(); return; }
  if (action === 'reset-data') { await actions.resetAll(); return; }
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-weigh-pig]');
  if (btn) actions.saveWeight(btn.dataset.weighPig);
});

document.addEventListener('change', async (e) => {
  const input = e.target;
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
      } catch { toast('That photo could not be read'); }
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

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (kind === 'pig') return actions.savePig(form);
  if (kind === 'task') return actions.saveTask(form);
  if (kind === 'symptom') return actions.saveSymptom(form);
  if (kind === 'visit') return actions.saveVisit(form);
});

on('wheekly:refresh', () => route());
on('wheekly:badge', () => refreshBadge());

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  try {
    await dbOpen();
    await seedDefaults();
  } catch (err) {
    console.error('IndexedDB unavailable', err);
    viewEl().innerHTML = `<div class="empty" style="margin-top:20px"><span class="empty-art">${icon('alert')}</span>Wheekly can't open its local database. Private browsing or a storage-blocking setting may be the cause.</div>`;
    return;
  }
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  window.addEventListener('hashchange', route);
  await route();
  renderWeighToday();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {});
    }).catch((err) => console.warn('SW registration failed', err));
  }
}

boot();
