/* Wheekly — views/settings.js */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon } from '../ui.js';
import { plural, CURRENCIES } from '../model.js';
import { getCurrency } from '../prefs.js';
import { getTheme, paletteOf, resolveMode } from '../theme.js';
import { APP_VERSION } from '../version.js';

const PALETTE_META = {
  cream: 'Cream & rose',
  sage: 'Sage',
  lavender: 'Lavender',
  apricot: 'Apricot',
  dusk: 'Dusk',
};

function appearanceCard() {
  const theme = getTheme();
  const mode = resolveMode(theme.mode);
  const active = paletteOf(theme, mode);
  const pv = (id) => `<button class="palette-card pv-${id}" type="button" data-action="set-palette" data-palette="${id}"
      aria-pressed="${theme.palette === id}" aria-label="${esc(PALETTE_META[id])}${id === 'dusk' ? ', dark and warm' : ''}">
      <span class="palette-check" aria-hidden="true">${icon('check')}</span>
      <span class="palette-preview"><i role="img" aria-label="Background"></i><i role="img" aria-label="Surface"></i><i role="img" aria-label="Accent"></i></span>
      <b>${esc(PALETTE_META[id])}</b>
      <span>${id === 'dusk' ? 'Dark, warm' : 'Light'}</span>
    </button>`;
  return `<div class="card">
    <div class="section-head"><h2>Appearance</h2><span class="pill">${esc(active.name)}</span></div>
    <p class="tiny muted">Soft palettes, no glare. Your choice is saved on this device and included in backups.</p>
    <div class="palette-grid" role="group" aria-label="Colour palette">
      ${Object.keys(PALETTE_META).map(pv).join('')}
    </div>
    <div class="field mt-18">
      <label>Light or dark</label>
      <div class="theme-row" role="group" aria-label="Light or dark">
        <button class="btn ghost sm" type="button" data-action="set-mode" data-mode="system" aria-pressed="${theme.mode === 'system'}">Follow system</button>
        <button class="btn ghost sm" type="button" data-action="set-mode" data-mode="light" aria-pressed="${theme.mode === 'light'}">Light</button>
        <button class="btn ghost sm" type="button" data-action="set-mode" data-mode="dark" aria-pressed="${theme.mode === 'dark'}">Dark</button>
      </div>
    </div>
    <div class="custom-accent">
      <input type="color" id="accent-color" value="${esc(theme.custom)}" aria-label="Custom accent colour">
      <div class="grow">
        <b class="text-92">Custom accent</b>
        <p class="tiny muted m-0">Any colour works — the app darkens or lightens it until it reads clearly.</p>
      </div>
      <button class="btn sm ghost" type="button" data-action="use-accent">Use</button>
    </div>
  </div>`;
}

export async function viewSettings() {
  const [pigs, weights, symptoms, visits] = await Promise.all([db.all('pigs'), db.all('weights'), db.all('symptoms'), db.all('visits')]);
  let storage = '';
  let persisted = null;
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const used = (est.usage / 1048576).toFixed(1);
      const quota = est.quota >= 1073741824 ? (est.quota / 1073741824).toFixed(1) + ' GB' : Math.round(est.quota / 1048576) + ' MB';
      storage = `About ${used} MB used of ~${quota} available.`;
    }
    if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted();
  } catch {}
  const currency = getCurrency();
  const controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  return `<div class="page-head"><div><h1>More</h1><p>Appearance, backup, offline status and the small print.</p></div></div>

  ${appearanceCard()}

  <div class="card">
    <div class="section-head mb-6"><h2>Your data</h2><span class="pill">${plural(pigs.length, 'pig', 'pigs')}</span></div>
    <p class="tiny muted">${plural(weights.length, 'weigh-in', 'weigh-ins')} · ${plural(symptoms.length, 'symptom entry', 'symptom entries')} · ${plural(visits.length, 'vet visit', 'vet visits')}</p>
    <div class="btn-row">
      <button class="btn" data-action="export-backup">${icon('download')} Export backup</button>
      <button class="btn ghost" data-action="pick-import">${icon('upload')} Import</button>
    </div>
    <p class="tiny muted mt-12">The backup is a single JSON file with your photos and your appearance choice inside. Keep it in Drive, iCloud or wherever you keep important things.</p>
  </div>

  <div class="card">
    <h2 class="h-card">Money</h2>
    <div class="field">
      <label for="currency-select">Currency for vet costs</label>
      <select id="currency-select" name="currency">
        ${CURRENCIES.map((c) => `<option value="${c}" ${c === currency ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <div class="hint">Used on visits and in the PDF. Dates and grams stay as they are.</div>
    </div>
  </div>

  <div class="card">
    <h2 class="h-card">Offline</h2>
    <p class="tiny muted mb-8">${controlled ? 'Active — this app is cached and opens without a connection.' : 'Still installing. Reload once after the first visit.'}</p>
    <p class="tiny muted m-0">${storage}</p>
    <p class="tiny muted mt-6">${persisted === true
      ? 'Storage is persistent — the browser will not clear it to free space.'
      : persisted === false ? 'Storage is best-effort: a full device could clear it. A backup is the real safety net.' : ''}</p>
    <p class="notice mt-12">On iPhone: Share → Add to Home Screen. On Android: menu → Install app. The log keeps working in airplane mode.</p>
  </div>

  <div class="card">
    <h2 class="h-card">Reset</h2>
    <p class="tiny muted">Deletes every pig, weight, care log, photo and visit on this device. Export a backup first if there's any doubt.</p>
    <button class="btn danger sm" data-action="reset-data">Erase all data</button>
  </div>

  <div class="card flat card-tint">
    <h2 class="h-card">About Wheekly</h2>
    <p class="tiny muted mb-6">MVP · version ${APP_VERSION}</p>
    <p class="tiny muted">A calm log for guinea pig people. It records weight, care, photos and vet costs — it does not diagnose, triage or replace a vet. Google Drive sync is planned for phase 2; today your data stays in this browser.</p>
    <p class="tiny mt-8"><a class="link" href="../">← Back to the Wheekly page</a></p>
  </div>

  <p class="tiny muted center mt-20">Made for guinea pig people. Wheek!</p>`;
}
