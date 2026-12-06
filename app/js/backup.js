/* Wheekly — backup.js
   JSON backup: export, encoding/decoding of blobs, atomic import.

   Import order matters and is deliberate:
     1. read + parse the file,
     2. decode every record in memory (blobs, nested arrays),
     3. migrate a v1 backup to the v2 shape,
     4. validate ids, dates, numbers and image types,
     5. only then open ONE readwrite transaction across every store.
   Any failure before step 5 leaves the existing log untouched; any failure
   inside step 5 aborts the transaction, which rolls every store back. */
import { db, STORES, DB_VERSION } from './db.js';
import { todayISO, migrateV1Snapshot, migrateSnapshotToV4, validateSnapshot, migrateTaskNames, normalizeBackupSettings, repairSnapshotRefs, stampDay } from './model.js';
import { toast, confirmSheet, guarded } from './ui.js';
import { esc } from './text.js';
import { getTheme, setTheme } from './theme.js';
import { getDensity, setDensity, getCurrency, getCalendarPrefs, setCalendarPrefs } from './prefs.js';
import { getNotifPrefs, setNotifPrefs } from './notify.js';
import { t, setLang, getLangPref, getLocale } from './i18n/index.js';
import { buildPackage, readPackage } from './package.js';
import { APP_VERSION } from './version.js';

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Local-only preferences that belong with the log. */
export function readSettings() {
  const out = { theme: getTheme(), lang: getLangPref(), density: getDensity(), calendar: getCalendarPrefs() };
  try {
    /* The effective currency, not the raw override: a French phone that never
       touched the setting still shows euros, and the backup should bring that
       back on a device whose locale differs. */
    out.currency = getCurrency();
    out.lastExport = localStorage.getItem('wheekly.lastExport') || '';
  } catch { /* storage blocked: defaults are fine */ }
  /* Reminders live in localStorage too: carried through the backup, restored
     as-is. A device without the permission keeps the toggle off on its own,
     because a notification is only ever shown when the permission is there. */
  try { out.notif = getNotifPrefs(); } catch { /* storage blocked */ }
  return out;
}

export function backupPayload(data, settings, exportedAt = new Date().toISOString()) {
  return { app: 'wheekly', version: DB_VERSION, exportedAt, settings, data };
}

/**
 * Hand a file to Web Share when the browser can really share it (Android:
 * "Save to Drive" is then two taps), download it otherwise.
 * @returns {Promise<'shared'|'downloaded'|'cancelled'|'failed'>}
 */
export async function deliverFile(blob, filename, type) {
  const file = typeof File !== 'undefined' ? new File([blob], filename, { type }) : null;
  if (file && navigator.canShare && navigator.share) {
    try {
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      /* Anything else falls through to the download: the person asked for a
         backup, the gesture to deliver it is our problem, not theirs. */
    }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

function stampExport() {
  /* Only a share or a download that really happened counts as a backup: a
     cancelled share is not one, and the 30-day reminder must not go quiet
     because the person changed their mind. */
  try { localStorage.setItem('wheekly.lastExport', stampDay()); } catch { /* storage blocked */ }
}

/** The one backup gesture: a ZIP package with the log, real photos and a note. */
export async function exportPackage() {
  return guarded(async () => {
    const exportedAt = new Date().toISOString();
    const data = {};
    for (const name of Object.keys(STORES)) data[name] = await db.all(name);
    const pkg = await buildPackage({
      data, settings: readSettings(), exportedAt, appVersion: APP_VERSION, dbVersion: DB_VERSION,
    });
    const blob = new Blob([pkg.bytes], { type: 'application/zip' });
    const outcome = await deliverFile(blob, pkg.fileName, 'application/zip');
    if (outcome === 'shared' || outcome === 'downloaded') {
      stampExport();
      toast(t('toast.package_ready', { n: pkg.photoCount }));
    } else if (outcome === 'failed') {
      toast(t('toast.package_failed'));
    }
    return outcome;
  }, t('backup.import_failed'));
}

export async function exportBackup() {
  const exportedAt = new Date().toISOString();
  const payload = backupPayload({}, readSettings(), exportedAt);
  for (const name of Object.keys(STORES)) {
    const rows = await db.all(name);
    payload.data[name] = await Promise.all(rows.map((row) => encodeRecord(row)));
  }
  const prefix = getLocale() === 'fr' ? 'wheekly-sauvegarde' : 'wheekly-backup';
  const filename = `${prefix}-${todayISO()}.json`;
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const outcome = await deliverFile(blob, filename, 'application/json');
  if (outcome === 'shared' || outcome === 'downloaded') {
    stampExport();
    toast(t('toast.backup_downloaded'));
  }
}

export async function encodeRecord(record) {
  if (record instanceof Blob) {
    return { __wheeklyBlob: true, type: record.type, data: await blobToDataURL(record) };
  }
  if (Array.isArray(record)) {
    return Promise.all(record.map((item) => encodeRecord(item)));
  }
  if (record && typeof record === 'object' && !(record instanceof Date)) {
    const out = {};
    for (const [key, value] of Object.entries(record)) out[key] = await encodeRecord(value);
    return out;
  }
  return record;
}

export function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Blob from a data URL, refusing anything that is not a still image. */
export function dataURLToBlob(dataUrl) {
  const text = String(dataUrl || '');
  const comma = text.indexOf(',');
  if (comma < 0) throw new Error(t('backup.bad_image_data'));
  const meta = text.slice(0, comma);
  const b64 = text.slice(comma + 1);
  const type = (meta.match(/data:([^;]+)/) || [])[1] || '';
  if (!ALLOWED_IMAGE_TYPES.has(type)) throw new Error(t('backup.bad_image_type', { type: type || t('common.unknown') }));
  if (Math.ceil((b64.length * 3) / 4) > 20 * 1024 * 1024) throw new Error(t('backup.photo_too_big'));
  let bin;
  try {
    bin = atob(b64);
  } catch {
    throw new Error(t('backup.photo_unreadable'));
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function decodeRecord(record) {
  /* A package already rebuilt its photos as real Blobs: walk them untouched,
     never into a plain `{}`. */
  if (record instanceof Blob) return record;
  if (Array.isArray(record)) {
    return Promise.all(record.map((item) => decodeRecord(item)));
  }
  if (record && typeof record === 'object' && record.__wheeklyBlob) {
    return dataURLToBlob(record.data);
  }
  if (record && typeof record === 'object') {
    const out = {};
    for (const [key, value] of Object.entries(record)) out[key] = await decodeRecord(value);
    return out;
  }
  return record;
}

/** Decode + migrate + validate, in memory. Throws with a readable message. */
function damaged(errors) {
  return new Error(t('backup.damaged', {
    errors: [errors.slice(0, 3).join('; '), errors.length > 3 ? t('backup.more_errors', { n: errors.length - 3 }) : ''].filter(Boolean).join('; '),
  }));
}

export async function prepareImport(parsed) {
  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'wheekly' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error(t('backup.not_wheekly'));
  }
  /* A file written by a newer app may carry stores this build does not know:
     importing it would replace the log with a subset. Refuse instead. */
  const declared = Number(parsed.version) || 1;
  if (declared > DB_VERSION) throw new Error(t('backup.too_new', { version: declared, current: DB_VERSION }));
  const decoded = {};
  for (const name of Object.keys(STORES)) {
    const rows = parsed.data[name];
    if (rows == null) { decoded[name] = []; continue; }
    if (!Array.isArray(rows)) throw new Error(t('backup.damaged_section', { name: t('backup.section.' + name) }));
    decoded[name] = await Promise.all(rows.map((row) => decodeRecord(row)));
  }
  /* Normalisation is deliberately forgiving (it gives defaults to fields an
     older build never wrote), so a current-format file is checked *before*
     that pass: `remind: "yes"` or `time: "25:00"` must be refused, not
     silently coerced. Older files are validated after migration. */
  if (declared >= DB_VERSION) {
    const rawErrors = validateSnapshot(decoded);
    if (rawErrors.length) throw damaged(rawErrors);
  }
  const isV1 = !parsed.version || Number(parsed.version) < 2;
  const legacy = isV1 ? migrateV1Snapshot(decoded) : decoded;
  /* v3 → v4 is additive too: an old file gains an empty appointments list,
     and no existing row is rewritten on the way in. */
  const snapshot = migrateSnapshotToV4(legacy);
  /* Old backups carry the English default task names: give them the stable
     key so they read in French, without rewriting what the person typed. */
  snapshot.tasks = migrateTaskNames(snapshot.tasks || []);
  /* Repair dangling references before validating: a task pointing at a Chon
     that left the file would otherwise be invisible on every screen. */
  const repaired = repairSnapshotRefs(snapshot);
  const errors = validateSnapshot(repaired.snapshot);
  if (errors.length) throw damaged(errors);
  const settings = normalizeBackupSettings(parsed.settings);
  return {
    snapshot: repaired.snapshot,
    repairs: repaired.repairs,
    isV1,
    version: isV1 ? 1 : Number(parsed.version) || 2,
    settings,
  };
}

/** One readable line per kind of repaired reference, or '' if none. */
/**
 * Replace every store with one snapshot in ONE transaction: any failing put
 * aborts the transaction and the previous log stays exactly as it was.
 * Exported so the rollback guarantee is tested against a real fake store.
 */
export async function writeSnapshot(snapshot) {
  const names = Object.keys(STORES);
  await db.transaction(names, 'readwrite', (s) => {
    for (const name of names) {
      s[name].clear();
      for (const row of snapshot[name] || []) s[name].put(row);
    }
  });
}

/** One readable line per kind of repaired reference, or '' if none. */
export function repairSummary(repairs = {}) {
  const parts = ['tasks', 'archived', 'concerns', 'links']
    .filter((kind) => Number(repairs[kind]) > 0)
    .map((kind) => t(`backup.repair.${kind}`, { n: repairs[kind] }));
  return parts.join(', ');
}

/**
 * One refusal line: the reason, then “nothing was changed” exactly once.
 *
 * Every refused import ends here, and no dictionary key carries the clause any
 * more: it is appended in this one place. `backup.too_new` used to end with
 * it, so the person read the sentence twice, and a key ending on its own full
 * stop got a second period (“Rien n’a été modifié..”). The `includes` guard
 * stays as a net for any message that still brings its own copy.
 */
export function refusalToast(message) {
  const reason = String(message || '').trim().replace(/[.;]+$/, '');
  const unchanged = String(t('backup.unchanged')).trim();
  if (reason.includes(unchanged.replace(/\.$/, ''))) return `${reason}.`;
  return `${reason}. ${unchanged}`;
}

/** Read a .zip package or an older .json backup, then the one shared path. */
export async function importBackup(file) {
  if (!file) return;
  const name = String(file.name || '');
  const isZip = /\.zip$/i.test(name) || /zip/.test(String(file.type || ''));
  if (file.size > (isZip ? MAX_PACKAGE_BYTES : MAX_FILE_BYTES)) { toast(t('backup.too_large')); return; }
  let parsed;
  if (isZip) {
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      toast(refusalToast(t('zip.truncated')));
      return;
    }
    try {
      /* Manifest, versions, SHA-256 and CRC are all checked inside readPackage,
         before any record is decoded or any store is opened. */
      parsed = (await readPackage(bytes, { appVersion: APP_VERSION, dbVersion: DB_VERSION })).payload;
    } catch (err) {
      console.warn('Wheekly package refused:', err);
      toast(refusalToast(err.message));
      return;
    }
  } else {
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      toast(refusalToast(t('backup.not_json')));
      return;
    }
  }
  let prepared;
  try {
    prepared = await prepareImport(parsed);
  } catch (err) {
    console.warn('Wheekly import refused:', err);
    toast(refusalToast(err.message));
    return;
  }
  const { snapshot, version, settings, repairs } = prepared;
  const counts = Object.entries(snapshot)
    .filter(([, v]) => (v || []).length > 0)
    .map(([k, v]) => {
      const n = (v || []).length;
      return t('backup.count', { n, store: t(`backup.${n === 1 ? 'one' : 'store'}.${k}`) });
    })
    .join(', ') || t('backup.nothing');
  const summary = repairSummary(repairs);
  const ok = await confirmSheet({
    title: t('backup.restore_title', { version }),
    body: `<p>${esc(t('backup.restore_body', { counts }))}</p>
      ${summary ? `<p class="tiny">${esc(t('backup.repaired', { list: summary }))}</p>` : ''}
      <p class="tiny muted">${esc(t('backup.restore_foot'))}</p>`,
    okLabel: t('backup.replace'),
    cancelLabel: t('common.cancel'),
    danger: true,
  });
  if (!ok) return;
  await guarded(async () => {
    await writeSnapshot(snapshot);
    if (settings) {
      try {
        if (settings.theme) setTheme(settings.theme);
        if (settings.currency) localStorage.setItem('wheekly.currency', settings.currency);
        if (settings.density) setDensity(settings.density);
        if (settings.lastExport) localStorage.setItem('wheekly.lastExport', settings.lastExport);
        if (settings.calendar) setCalendarPrefs(settings.calendar);
        if (settings.notif) setNotifPrefs(settings.notif);
      } catch { /* storage blocked: a damaged settings block never blocks the restore */ }
    }
    if (settings && settings.lang) {
      try { setLang(settings.lang); } catch { /* a damaged language block never blocks the restore */ }
    }
    toast(t(version === 1 ? 'backup.restored_v1' : 'backup.restored'));
    setTimeout(() => location.reload(), 700);
  }, t('backup.import_failed'));
}
