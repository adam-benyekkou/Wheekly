/* Wheekly — backup.js
   JSON backup: export, encoding/decoding of blobs, import. */
import { db, STORES } from './db.js';
import { todayISO, migrateV1Snapshot } from './model.js';
import { toast } from './ui.js';

export async function exportBackup() {
  const payload = { app: 'wheekly', version: 2, exportedAt: new Date().toISOString(), data: {} };
  for (const name of Object.keys(STORES)) {
    const rows = await db.all(name);
    payload.data[name] = await Promise.all(rows.map((row) => encodeRecord(row)));
  }
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `wheekly-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup downloaded');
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

export function dataURLToBlob(dataUrl) {
  const [meta, b64] = String(dataUrl).split(',');
  const type = (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export async function decodeRecord(record) {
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

export async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast('That file is not valid JSON'); return;
  }
  if (!parsed || parsed.app !== 'wheekly' || !parsed.data) { toast('Not a Wheekly backup'); return; }
  const counts = Object.entries(parsed.data).map(([k, v]) => `${v.length} ${k}`).join(', ');
  if (!confirm(`Replace everything on this device with this backup?\n\n${counts}\n\nThis cannot be undone.`)) return;
  try {
    // Decode everything first, then migrate v1 backups to the v2 shape.
    const decoded = {};
    for (const name of Object.keys(STORES)) {
      decoded[name] = await Promise.all((parsed.data[name] || []).map(decodeRecord));
    }
    const isV1 = !parsed.version || Number(parsed.version) < 2;
    const snapshot = isV1 ? migrateV1Snapshot(decoded) : decoded;
    for (const name of Object.keys(STORES)) {
      await db.clear(name);
      const rows = snapshot[name] || [];
      if (rows.length) await db.putMany(name, rows);
    }
    toast('Backup restored');
    setTimeout(() => location.reload(), 600);
  } catch (err) {
    console.error(err);
    toast('Import failed — the backup may be damaged');
  }
}
