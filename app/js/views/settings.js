/* Wheekly — views/settings.js */
import { db } from '../db.js';
import { esc } from '../text.js';
import { icon, faceSvg } from '../ui.js';
import { CURRENCIES, daysBetween, todayISO } from '../model.js';
import { backupDue as backupDueFor, daysSinceBackup, lastExportISO } from './home.js';
import { getCurrency, getDensity, getCalendarPrefs } from '../prefs.js';
import { t, num, getLangPref, localeTag } from '../i18n/index.js';
import { getTheme } from '../theme.js';
import { getNotifPrefs, detectNotifSupport } from '../notify.js';
import { canInstall, isStandalone } from '../install.js';
import { calendarEvents, countEvents } from '../ics.js';
import { APP_VERSION } from '../version.js';

const PALETTE_KEYS = {
  cream: 'settings.palette.cream',
  sage: 'settings.palette.sage',
  lavender: 'settings.palette.lavender',
  apricot: 'settings.palette.apricot',
  dusk: 'settings.palette.dusk',
};

/* Swatches are generated from the palette table, never copied as hexes in CSS:
   one source of truth (js/palettes.js), and a palette edit cannot drift. */
const PALETTES = globalThis.WHEEKLY_PALETTES;

/** Install row: only when the browser can really install, or once it's done. */
function installCard() {
  if (isStandalone()) {
    return `<div class="card flat card-tint">
      <div class="section-head"><h2>${esc(t('settings.install'))}</h2><span class="pill">${icon('check')} ${esc(t('settings.installed'))}</span></div>
      <p class="tiny muted m-0">${esc(t('settings.install_body'))}</p>
    </div>`;
  }
  if (canInstall()) {
    return `<div class="card">
      <h2 class="h-card">${esc(t('settings.install'))}</h2>
      <p class="tiny muted mb-8">${esc(t('settings.install_body'))}</p>
      <button class="btn sm" type="button" data-action="install-app">${esc(t('settings.install_cta'))}</button>
    </div>`;
  }
  return '';
}

function swatchPreview(id) {
  const pal = PALETTES && PALETTES.PALETTES[id];
  if (!pal) return '';
  return `<span class="palette-preview" aria-hidden="true"><i style="background:${pal.bg}"></i><i style="background:${pal.surface}"></i><i style="background:${pal.accent}"></i></span>`;
}

function appearanceCard() {
  const theme = getTheme();
  /* Each palette carries its own light: four light skins and one dark. There is
     no separate light/dark control to offer, because it would contradict the
     palette card the person just picked. */
  const pv = (id) => `<button class="palette-card${id === 'dusk' ? ' palette-wide' : ''}" type="button" data-action="set-palette" data-palette="${id}"
      aria-pressed="${theme.palette === id}" aria-label="${esc(t(PALETTE_KEYS[id]) + (id === 'dusk' ? t('settings.palette.dark_warm') : ''))}">
      <span class="palette-check" aria-hidden="true">${icon('check')}</span>
      ${swatchPreview(id)}
      <b>${esc(t(PALETTE_KEYS[id]))}</b>
      <span>${esc(t(id === 'dusk' ? 'settings.dark_warm' : 'settings.light'))}</span>
    </button>`;
  return `<div class="card">
    <div class="section-head"><h2>${esc(t('settings.appearance'))}</h2><span class="pill">${esc(PALETTE_KEYS[theme.palette] ? t(PALETTE_KEYS[theme.palette]) : t('settings.palette.custom'))}</span></div>
    <p class="tiny muted">${esc(t('settings.appearance_body'))}</p>
    <div class="palette-grid" role="group" aria-label="${esc(t('settings.palette_group'))}">
      ${Object.keys(PALETTE_KEYS).map(pv).join('')}
    </div>
    <div class="custom-accent">
      <input type="color" id="accent-color" value="${esc(theme.custom)}" aria-label="${esc(t('settings.custom_accent_aria'))}">
      <div class="grow">
        <b class="text-92">${esc(t('settings.custom_accent'))}</b>
        <p class="tiny muted m-0">${esc(t('settings.custom_accent_body'))}</p>
      </div>
      <button class="btn sm ghost" type="button" data-action="use-accent">${esc(t('settings.use'))}</button>
    </div>
  </div>`;
}

/** Comfortable / Compact — rhythm only, persisted before paint. */
function densityCard() {
  const density = getDensity();
  const option = (value, label, lines) => `<button class="density-card ${value}" type="button"
      data-action="set-density" data-density="${value}" aria-pressed="${density === value}">
      <span class="preview" aria-hidden="true">${'<i></i>'.repeat(lines)}</span>
      <b>${esc(label)}</b>
    </button>`;
  return `<div class="card">
    <h2 class="h-card">${esc(t('settings.density'))}</h2>
    <p class="tiny muted mb-8">${esc(t('settings.density_body'))}</p>
    <div class="density-grid" role="group" aria-label="${esc(t('settings.density'))}">
      ${option('comfortable', t('settings.density.comfortable'), 3)}
      ${option('compact', t('settings.density.compact'), 4)}
    </div>
  </div>`;
}

/** French / English / follow the system — changes without a reload. */
function languageCard() {
  const pref = getLangPref();
  const choice = (value, label) => `<button class="btn ${pref === value ? '' : 'ghost'} sm" type="button"
      data-action="set-lang" data-lang="${value}" aria-pressed="${pref === value}">${esc(label)}</button>`;
  return `<div class="card">
    <h2 class="h-card">${esc(t('settings.language'))}</h2>
    <p class="tiny muted mb-8">${esc(t('settings.language_body'))}</p>
    <div class="theme-row" role="group" aria-label="${esc(t('settings.language'))}">
      ${choice('fr', t('settings.lang.fr'))}
      ${choice('en', t('settings.lang.en'))}
      ${choice('system', t('settings.lang.system'))}
    </div>
  </div>`;
}

/** Local care reminders: one toggle, off until asked for. */
function notifCard() {
  const prefs = getNotifPrefs();
  const support = detectNotifSupport();
  const usable = support.state === 'ok';
  const on = prefs.enabled && usable;
  /* The explanation never blames the person: the platform cannot, so we say
     which one and what would change it. */
  const why = support.state === 'ios-install'
    ? t('notif.ios')
    : support.state === 'unsupported' ? t('notif.unsupported') : '';
  const state = on ? t('notif.on') : (usable ? t('notif.sub') : why);
  return `<div class="card">
    <h2 class="h-card">${esc(t('notif.title'))}</h2>
    <label class="row-check notif-row">
      <input type="checkbox" id="notif-toggle" data-notif-toggle ${on ? 'checked' : ''} ${usable ? '' : 'disabled'}>
      <span>${esc(t('notif.toggle'))}</span>
    </label>
    <p class="tiny muted">${esc(state)}</p>
    ${usable ? `<p class="tiny muted m-0">${esc(t('notif.foot'))}</p>` : ''}
  </div>`;
}

/** After an export the line updates in place: no scroll jump, no re-render. */
export function refreshLastExport() {
  const el = document.getElementById('backup-last-export');
  if (el) el.textContent = lastExportText(lastExportISO());
}

/** "Dernier paquet : hier" — in words, never a raw ISO date. */
function lastExportText(iso) {
  if (!iso) return t('settings.last_export_none');
  const days = Math.max(0, daysBetween(String(iso).slice(0, 10), todayISO()));
  const when = days === 0 ? t('settings.last_export_today') : t('settings.last_export_days', { n: days });
  return t('settings.last_export', { when });
}

function calendarCard(prefs, ready) {
  const row = (key, label) => `<label class="row-check">
      <input type="checkbox" data-calendar="${key}" ${prefs[key] ? 'checked' : ''}>
      <span>${esc(label)}</span>
    </label>`;
  return `<div class="card">
    <h2 class="h-card">${esc(t('calendar.title'))}</h2>
    <p class="tiny muted">${esc(t('calendar.sub'))}</p>
    <div class="calendar-checks">
      ${row('care', t('calendar.care'))}
      ${row('treatments', t('calendar.treatments'))}
      ${row('birthdays', t('calendar.birthdays'))}
      ${row('appointments', t('calendar.appointments'))}
      ${row('alarm', t('calendar.alarm'))}
    </div>
    ${ready ? '' : `<p class="tiny muted mb-8">${esc(t('calendar.empty'))}</p>`}
    <button class="btn block" type="button" data-action="export-calendar" ${ready ? '' : 'disabled'}>${icon('download')} ${esc(t('calendar.export'))}</button>
  </div>`;
}

export async function viewSettings() {
  const [pigs, weights, symptoms, visits, tasks, logs, treatments, appointments] = await Promise.all([
    db.all('pigs'), db.all('weights'), db.all('symptoms'), db.all('visits'),
    db.all('tasks'), db.all('logs'), db.all('treatments'), db.all('appointments'),
  ]);
  let storage = '';
  let persisted = null;
  const fmt1 = new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 1 });
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const used = fmt1.format(est.usage / 1048576);
      const quota = est.quota >= 1073741824
        ? fmt1.format(est.quota / 1073741824) + ' ' + t('unit.gb')
        : num(Math.round(est.quota / 1048576)) + ' ' + t('unit.mb');
      storage = t('settings.storage_about', { used, quota, mb: t('unit.mb') });
    }
    if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted();
  } catch {}
  const currency = getCurrency();
  const controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  /* One reminder rule for Home and Settings: same helper, same intake, so a
     snooze or a fresh export can never mean two different things. */
  const lastExport = lastExportISO();
  const backupDue = backupDueFor(pigs);
  const backupDays = daysSinceBackup(pigs);
  return `<div class="settings-back-row">
    <button class="btn ghost sm" type="button" data-action="settings-back">${icon('back')} ${esc(t('settings.back'))}</button>
  </div>
  <div class="page-head"><div><h1>${esc(t('settings.title'))}</h1><p>${esc(t('settings.sub'))}</p></div></div>

  ${appearanceCard()}

  ${densityCard()}

  ${languageCard()}

  ${notifCard()}

  ${calendarCard(getCalendarPrefs(), countEvents(calendarEvents({
    tasks, logs, pigs, treatments, symptoms, appointments, today: todayISO(), include: getCalendarPrefs(),
  })) > 0)}

  <div class="card">
    <div class="section-head mb-6"><h2>${esc(t('settings.data'))}</h2><span class="pill">${esc(t('pigs.count_short', { n: pigs.length }))}</span></div>
    <p class="tiny muted">${esc(t('settings.weigh_count', { n: weights.length }))} · ${esc(t('settings.symptom_count', { n: symptoms.length }))} · ${esc(t('settings.visit_count', { n: visits.length }))}</p>
    ${backupDue ? `<p class="notice mt-12"><b>${esc(lastExport ? t('home.backup_last', { n: backupDays }) : t('home.backup_never'))}</b><br>${esc(t('settings.backup_nudge'))}</p>` : ''}
    <div class="btn-row">
      <button class="btn" data-action="export-package">${icon('download')} ${esc(t('settings.export_package'))}</button>
      <button class="btn ghost" data-action="pick-import">${icon('upload')} ${esc(t('settings.import'))}</button>
    </div>
    <p class="tiny muted mt-12" id="backup-last-export">${esc(lastExportText(lastExport))}</p>
    <p class="tiny muted">${esc(t('settings.backup_body'))}</p>
    <div class="mt-6">
      <button class="btn ghost sm" data-action="export-backup">${esc(t('settings.export_json'))}</button>
    </div>
  </div>

  <div class="card">
    <h2 class="h-card">${esc(t('settings.money'))}</h2>
    <div class="field">
      <label for="currency-select">${esc(t('settings.currency'))}</label>
      <select id="currency-select" name="currency">
        ${CURRENCIES.map((c) => `<option value="${c}" ${c === currency ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <div class="hint">${esc(t('settings.currency_hint'))}</div>
    </div>
  </div>

  ${installCard()}

  <div class="card">
    <h2 class="h-card">${esc(t('settings.offline'))}</h2>
    <p class="tiny muted mb-8">${esc(t(controlled ? 'settings.offline_active' : 'settings.offline_installing'))}</p>
    <p class="tiny muted m-0">${esc(storage)}</p>
    <p class="tiny muted mt-6">${persisted === true
      ? esc(t('settings.storage_persistent'))
      : persisted === false ? esc(t('settings.storage_besteffort')) : ''}</p>
    ${persisted === false ? `<div class="mt-12">
      <button class="btn ghost sm" type="button" data-action="request-persist">${esc(t('settings.storage_ask'))}</button>
      <p class="tiny muted mt-6">${esc(t('settings.storage_ask_body'))}</p>
    </div>` : ''}
    ${canInstall() || isStandalone() ? '' : `<p class="notice mt-12">${esc(t('settings.install_hint'))}</p>`}
  </div>

  <div class="card">
    <h2 class="h-card">${esc(t('settings.reset'))}</h2>
    <p class="tiny muted">${esc(t('settings.reset_body'))}</p>
    <button class="btn danger sm" data-action="reset-data">${esc(t('settings.erase'))}</button>
  </div>

  <div class="card flat card-tint">
    <h2 class="h-card">${faceSvg('about-mark')}${esc(t('settings.about'))}</h2>
    <p class="tiny muted mb-6">${esc(t('settings.version', { version: APP_VERSION }))}</p>
    <p class="tiny muted">${esc(t('settings.about_body'))}</p>
    <p class="tiny mt-8"><a class="link" href="../">${esc(t('settings.landing_link'))}</a></p>
  </div>

  <p class="tiny muted center mt-20">${esc(t('settings.footer'))}</p>`;
}
