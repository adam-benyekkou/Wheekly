/* Wheekly — package.js
   One backup file: a ZIP holding wheekly.json, real photo files, manifest.json
   and LISEZMOI.txt. Pure (no DB, no DOM), so a package can be built and read
   in a node test exactly as on a phone.

   wheekly.json is the very same payload the JSON export has always written;
   the only difference is that a photo field is a reference
   `{__wheeklyPhoto: 'photos/<id>.jpg', type}` instead of an embedded base64
   blob. Importing an older JSON file (photos in base64) keeps working — the
   reader below is not involved in that path at all. */
import { t, getLocale } from './i18n/index.js';
import { readZip, writeZip, sha256Hex } from './zip.js';

export const PACKAGE_FORMAT = 'wheekly-package';
export const PACKAGE_VERSION = 1;
export const PACKAGE_NAME = 'wheekly.json';
export const MANIFEST_NAME = 'manifest.json';
/* The note follows the app language; the importer never looks at its name,
   only at the manifest, so an old package with LISEZMOI.txt still reads. */
export const README_NAMES = { en: 'README.txt', fr: 'LISEZMOI.txt' };
export function readmeName(lang = getLocale()) {
  return README_NAMES[lang] || README_NAMES.en;
}

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXT_BY_TYPE = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export function extensionFor(type) {
  return EXT_BY_TYPE[type] || 'bin';
}

/** Only what a ZIP name can carry safely; ids are opaque, so sanitise them. */
function safeId(id) {
  return String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || 'item';
}

/** `wheekly-backup-2026-12-05.zip`, or the French name in French. */
export function packageFileName(day, lang = getLocale()) {
  const prefix = lang === 'fr' ? 'wheekly-sauvegarde' : 'wheekly-backup';
  return `${prefix}-${String(day).slice(0, 10)}.zip`;
}

/** The short, honest note at the root of every package, in the app language. */
export function readmeText({ date, counts, lang = getLocale() } = {}) {
  const when = date || '';
  if (lang === 'fr') {
    const lines = [
      'Wheekly — sauvegarde',
      '',
      `Créée le ${when}.`.replace(' .', '.'),
      '',
      'Ce fichier contient :',
      '- wheekly.json : tout ton carnet (Chons, pesées, soins, soucis, visites, rendez-vous, traitements) et tes réglages ;',
      '- photos/ : les photos de tes Chons, en fichiers séparés ;',
      '- manifest.json : la liste des fichiers, avec leur taille et leur empreinte, pour vérifier que rien n’a bougé.',
      counts ? `Comptes : ${counts}.` : '',
      '',
      'Pour le réimporter : ouvre Wheekly, Réglages, « Restaurer une sauvegarde », puis choisis ce fichier. Tout sera remplacé par ce qu’il contient.',
      '',
      'Ce paquet n’est pas chiffré. Il contient des données de santé de tes Chons et des photos : range-le dans un endroit sûr, et ne le partage pas au hasard.',
      '',
    ];
    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
  }
  const lines = [
    'Wheekly — backup',
    '',
    `Created on ${when}.`.replace(' .', '.'),
    '',
    'This file contains:',
    '- wheekly.json: your whole log (pigs, weigh-ins, care, health concerns, visits, appointments, treatments) and your settings;',
    '- photos/: your pigs’ photos, as separate files;',
    '- manifest.json: the list of files with their size and fingerprint, so you can check that nothing moved.',
    counts ? `Counts: ${counts}.` : '',
    '',
    'To restore it: open Wheekly, Settings, “Restore a backup”, then choose this file. Everything will be replaced by what it contains.',
    '',
    'This package is not encrypted. It holds your pigs’ health data and photos: keep it somewhere safe, and do not share it casually.',
    '',
  ];
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Every Blob in the log, lifted out of the JSON into its own file. */
async function detachBlobs(data) {
  const files = [];
  const used = new Set();
  const addFile = async (blob, preferred) => {
    let name = preferred;
    let n = 2;
    while (used.has(name)) name = preferred.replace(/(\.[a-z]+)$/, `-${n++}$1`);
    used.add(name);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files.push({ name, bytes, type: blob.type || 'application/octet-stream', size: bytes.length });
    return { __wheeklyPhoto: name, type: blob.type || 'application/octet-stream', size: bytes.length };
  };
  const walk = async (value, where) => {
    if (value instanceof Blob) return addFile(value, where);
    if (Array.isArray(value)) return Promise.all(value.map((item, i) => walk(item, `${where}-${i}`)));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [key, inner] of Object.entries(value)) {
        out[key] = await walk(inner, where ? `${where}-${key}` : key);
      }
      return out;
    }
    return value;
  };

  const out = {};
  for (const [store, rows] of Object.entries(data)) {
    out[store] = [];
    for (const row of rows || []) {
      const record = {};
      for (const [key, value] of Object.entries(row)) {
        if (value instanceof Blob) {
          /* Photos get the documented `photos/<id>.<ext>` name; anything else
             (a pig portrait, a visit invoice) is namespaced by store and key. */
          const base = store === 'photos' && key === 'blob'
            ? `photos/${safeId(row.id)}.${extensionFor(value.type)}`
            : `photos/${store}-${safeId(row.id)}-${safeId(key)}.${extensionFor(value.type)}`;
          record[key] = await addFile(value, base);
        } else {
          record[key] = await walk(value, '');
        }
      }
      out[store].push(record);
    }
  }
  return { data: out, files };
}

/**
 * Build the ZIP package.
 * @param {{data: object, settings: object, exportedAt?: string, appVersion: string, dbVersion: number, date?: Date}} input
 */
export async function buildPackage({ data, settings, exportedAt = new Date().toISOString(), appVersion, dbVersion, date = new Date() }) {
  const detached = await detachBlobs(data);
  const payload = { app: 'wheekly', version: dbVersion, exportedAt, settings, data: detached.data };
  const json = new TextEncoder().encode(JSON.stringify(payload));
  const counts = {};
  for (const [store, rows] of Object.entries(detached.data)) counts[store] = (rows || []).length;

  const files = [];
  for (const file of detached.files) {
    files.push({ name: file.name, size: file.size, sha256: await sha256Hex(file.bytes), type: file.type });
  }
  const countText = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([store, n]) => `${n} ${t('backup.' + (n === 1 ? 'one' : 'store') + '.' + store)}`)
    .join(', ');
  const manifest = {
    format: PACKAGE_FORMAT,
    packageVersion: PACKAGE_VERSION,
    appVersion,
    dbVersion,
    exportedAt,
    counts,
    files: [
      { name: PACKAGE_NAME, size: json.length, sha256: await sha256Hex(json), type: 'application/json' },
      ...files,
      { name: readmeName(), size: 0, sha256: '', type: 'text/plain' },
    ],
  };
  const readme = new TextEncoder().encode(readmeText({ date: String(exportedAt).slice(0, 10), counts: countText }));
  manifest.files[manifest.files.length - 1].size = readme.length;
  manifest.files[manifest.files.length - 1].sha256 = await sha256Hex(readme);

  const entries = [
    { name: PACKAGE_NAME, data: json },
    ...detached.files.map((file) => ({ name: file.name, data: file.bytes })),
    { name: MANIFEST_NAME, data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) },
    { name: readmeName(), data: readme },
  ];
  const zip = await writeZip(entries, { date });
  return { bytes: zip.bytes, method: zip.method, manifest, payload, fileName: packageFileName(exportedAt), photoCount: detached.files.length };
}

function parseManifest(rows) {
  const entry = rows.find((row) => row.name === MANIFEST_NAME);
  if (!entry) throw new Error(t('package.bad_manifest'));
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(entry.bytes));
  } catch {
    throw new Error(t('package.bad_manifest'));
  }
  if (!manifest || manifest.format !== PACKAGE_FORMAT) throw new Error(t('package.not_package'));
  return manifest;
}

/**
 * Read and verify a package. Nothing is written here: the caller still goes
 * through prepareImport (validation, migration) and one atomic transaction.
 * @returns {Promise<{payload: object, manifest: object, photoCount: number}>}
 */
export async function readPackage(bytes, { appVersion, dbVersion, limits } = {}) {
  const rows = await readZip(bytes, limits);
  const manifest = parseManifest(rows);
  const declared = Number(manifest.packageVersion) || 0;
  /* A future package may carry files or fields this build would silently drop:
     refuse instead of restoring a subset. */
  if (declared > PACKAGE_VERSION) throw new Error(t('package.future'));
  const declaredDb = Number(manifest.dbVersion) || 1;
  const currentDb = Number(dbVersion) || declaredDb;
  if (declaredDb > currentDb) throw new Error(t('package.future_db'));

  const jsonEntry = rows.find((row) => row.name === PACKAGE_NAME);
  if (!jsonEntry) throw new Error(t('package.missing_json'));

  /* Manifest first, then the archive: a missing file, a wrong hash and an
     unexpected photo are all caught before a single record is decoded. */
  const byName = new Map(rows.map((row) => [row.name, row]));
  const listed = new Map();
  for (const file of manifest.files || []) {
    if (!file || !file.name) throw new Error(t('package.bad_manifest'));
    const actual = byName.get(file.name);
    if (!actual) {
      if (file.name === PACKAGE_NAME) throw new Error(t('package.missing_json'));
      throw new Error(t('package.missing_photo', { name: file.name }));
    }
    if (Number(file.size) !== actual.bytes.length) throw new Error(t('package.bad_hash', { name: file.name }));
    if (file.sha256 && await sha256Hex(actual.bytes) !== file.sha256) throw new Error(t('package.bad_hash', { name: file.name }));
    listed.set(file.name, actual);
  }
  for (const row of rows) {
    if (row.name === MANIFEST_NAME) continue;
    if (!listed.has(row.name)) throw new Error(t('package.extra_photo', { name: row.name }));
  }

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(jsonEntry.bytes));
  } catch {
    throw new Error(t('backup.not_json'));
  }

  const photos = new Map();
  for (const row of rows) {
    if (row.name.startsWith('photos/')) photos.set(row.name, row.bytes);
  }
  const photoCount = photos.size;
  const rebuild = (value) => {
    if (Array.isArray(value)) return value.map(rebuild);
    if (value && typeof value === 'object') {
      if (typeof value.__wheeklyPhoto === 'string') {
        const name = value.__wheeklyPhoto;
        const data = photos.get(name);
        if (!data) throw new Error(t('package.missing_photo', { name }));
        const type = String(value.type || '');
        const allowed = IMAGE_TYPES.has(type) || type === 'application/pdf';
        if (!allowed) throw new Error(t('package.bad_photo', { name }));
        return new Blob([data], { type });
      }
      const out = {};
      for (const [key, inner] of Object.entries(value)) out[key] = rebuild(inner);
      return out;
    }
    return value;
  };
  payload.data = rebuild(payload.data);
  return { payload, manifest, photoCount };
}
