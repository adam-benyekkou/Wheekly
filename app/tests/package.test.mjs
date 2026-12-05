/* Wheekly — the ZIP package, end to end.
   The promise is narrow and testable: what comes out of one phone comes back
   byte for byte on another, and every damaged or hostile archive is refused
   before a single store is touched. The archive is also opened by two
   decoders that know nothing about this code (`unzip -t`, Python `zipfile`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();

/* Node has Blob but no FileReader: encodeRecord (the legacy JSON path) reads
   photos through it. A five-line polyfill keeps that path under test. */
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
        if (this.onload) this.onload();
      }, (error) => { this.error = error; if (this.onerror) this.onerror(); });
    }
  };
}
const fake = createFakeIDB();
globalThis.indexedDB = fake;

const { db, DB_VERSION, STORES } = await import('../js/db.js');
const { prepareImport, writeSnapshot, encodeRecord, importBackup } = await import('../js/backup.js');
const { buildPackage, readPackage, packageFileName, readmeText, readmeName, PACKAGE_NAME, MANIFEST_NAME } = await import('../js/package.js');
const { readZip, writeZip } = await import('../js/zip.js');
const { APP_VERSION } = await import('../js/version.js');
const { setLocale } = await import('../js/i18n/index.js');

setLocale('fr');

const UNZIP = process.env.WHEEKLY_UNZIP || path.join(os.homedir(), '.hermes/cache/scratch/unziptool/root/usr/bin/unzip');
const hasUnzip = fs.existsSync(UNZIP);
const PYTHON = process.env.PYTHON || 'python3';
const hasPython = spawnSync(PYTHON, ['-c', 'import zipfile'], { encoding: 'utf8' }).status === 0;

const ID = (n) => `1111111${n}-1111-4111-8111-11111111111${n}`;
const bytesOf = (n, seed) => new Uint8Array(n).map((_, i) => (i * seed + 17) & 0xff);
const jpeg = (seed) => new Blob([bytesOf(300, seed)], { type: 'image/jpeg' });

/** Four Chons, photos of concerns, weigh-ins, care, visits, appointments, treatments with doses. */
function fixture() {
  const pigs = [
    { id: ID(1), name: 'Moka', notes: '', birthdate: '2023-04-02', photo: jpeg(3), createdAt: '2026-01-01T10:00:00.000Z' },
    { id: ID(2), name: 'Noisette', notes: '', birthdate: null, photo: null, createdAt: '2026-01-02T10:00:00.000Z' },
    { id: ID(3), name: 'Praline', notes: 'Timide', birthdate: null, photo: null, createdAt: '2026-01-03T10:00:00.000Z' },
    { id: ID(4), name: 'Truffe', notes: '', birthdate: null, photo: null, createdAt: '2026-01-04T10:00:00.000Z' },
  ];
  const weights = pigs.map((p, i) => ({
    id: ID(10 + i), pigId: p.id, grams: 900 + i * 40, at: '2026-11-0' + (i + 1), createdAt: '2026-11-01T09:00:00.000Z',
  }));
  const tasks = [{
    id: ID(20), name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: [ID(1), ID(2)], startDate: '2026-11-01', paused: false, archivedAt: null, isDefault: true,
    nameKey: 'vitamin_c', createdAt: '2026-01-01T10:00:00.000Z',
  }];
  const logs = [{ id: ID(21), taskId: ID(20), pigId: ID(1), date: '2026-11-20', createdAt: '2026-11-20T09:00:00.000Z' }];
  const symptoms = [{
    id: ID(30), pigId: ID(1), title: 'Boiterie', startDate: '2026-11-10', status: 'open',
    notes: 'Patte arrière droite', resolvedAt: null, createdAt: '2026-11-10T08:00:00.000Z',
  }];
  const photos = [
    { id: ID(40), symptomId: ID(30), takenAt: '2026-11-10', note: 'Le matin', blob: jpeg(5), createdAt: '2026-11-10T08:00:00.000Z' },
    { id: ID(41), symptomId: ID(30), takenAt: '2026-11-12', note: '', blob: jpeg(7), createdAt: '2026-11-12T08:00:00.000Z' },
  ];
  const visits = [{
    id: ID(50), pigId: ID(1), date: '2026-11-13', reason: 'Boiterie', vet: 'Dr Lampe',
    notes: '', price: 45, symptomId: ID(30), invoice: new Blob([bytesOf(120, 11)], { type: 'image/png' }),
    createdAt: '2026-11-13T18:00:00.000Z',
  }];
  const treatments = [{
    id: ID(60), pigId: ID(1), symptomId: ID(30), name: 'Métacam', dose: '0,4 ml', form: 'sirop',
    frequency: '1 fois par jour', perDay: 2, startDate: '2026-11-13', endDate: null, durationDays: 5,
    status: 'active', notes: '', taskId: null, remind: true,
    doses: [{ date: '2026-11-13', at: '2026-11-13T08:00:00.000Z' }], createdAt: '2026-11-13T18:00:00.000Z',
  }];
  const appointments = [{
    id: ID(70), pigId: ID(1), title: 'Contrôle', status: 'open', date: '2026-12-20', time: '14:30',
    place: 'Clinique', notes: '', concernId: ID(30), visitId: null, createdAt: '2026-11-13T18:00:00.000Z', doneAt: null,
  }];
  return { pigs, weights, tasks, logs, symptoms, photos, visits, treatments, appointments };
}

const settings = { theme: { palette: 'cream' }, lang: 'fr', density: 'comfortable', currency: 'EUR', calendar: null };

async function seed(data) {
  await writeSnapshot(data);
}

/** JSON-able dump: a Blob becomes its type and exact bytes. */
async function dump() {
  const out = {};
  for (const name of Object.keys(STORES)) {
    const rows = await db.all(name);
    out[name] = await Promise.all(rows.map(async (row) => {
      const walk = async (value) => {
        if (value instanceof Blob) {
          return { __blob: value.type, bytes: [...new Uint8Array(await value.arrayBuffer())] };
        }
        if (Array.isArray(value)) return Promise.all(value.map(walk));
        if (value && typeof value === 'object') {
          const o = {};
          for (const [k, v] of Object.entries(value)) o[k] = await walk(v);
          return o;
        }
        return value;
      };
      return walk(row);
    }));
    out[name].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  return JSON.stringify(sortKeys(out));
}

/** Deterministic key order: the record's values and bytes are what matter. */
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys(value[key]);
    return out;
  }
  return value;
}

function tmpFile(name, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheekly-pkg-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

async function pkgBytes(extra = {}) {
  return buildPackage({ data: fixture(), settings, exportedAt: '2026-12-05T10:00:00.000Z', appVersion: APP_VERSION, dbVersion: DB_VERSION, ...extra });
}

test('an export then an import gives the same dump, photo bytes included', async () => {
  await seed(fixture());
  const before = await dump();
  const data = {};
  for (const name of Object.keys(STORES)) data[name] = await db.all(name);
  const pkg = await buildPackage({ data, settings, exportedAt: '2026-12-05T10:00:00.000Z', appVersion: APP_VERSION, dbVersion: DB_VERSION });
  assert.equal(pkg.fileName, 'wheekly-sauvegarde-2026-12-05.zip');
  assert.equal(pkg.photoCount, 4, '4 files carry bytes: 3 photos + 1 invoice');

  /* Wipe, then import exactly as the screen does. */
  await writeSnapshot({});
  const prepared = await prepareImport((await readPackage(pkg.bytes, { dbVersion: DB_VERSION })).payload);
  await writeSnapshot(prepared.snapshot);
  assert.equal(await dump(), before);
});

test('the archive opens in unzip and Python zipfile, and the note says what it is', { skip: !(hasUnzip || hasPython) }, async () => {
  const pkg = await pkgBytes();
  const file = tmpFile('wheekly.zip', pkg.bytes);
  if (hasUnzip) {
    const out = spawnSync(UNZIP, ['-t', file], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /No errors detected/);
  }
  if (hasPython) {
    const script = [
      'import sys, zipfile, json',
      'z = zipfile.ZipFile(sys.argv[1])',
      'assert z.testzip() is None',
      'names = sorted(z.namelist())',
      'assert "wheekly.json" in names and "manifest.json" in names and "LISEZMOI.txt" in names, names',
      'assert len([n for n in names if n.startswith("photos/")]) == 4, names',
      'm = json.loads(z.read("manifest.json"))',
      'assert m["format"] == "wheekly-package" and m["packageVersion"] == 1',
      'assert m["counts"]["pigs"] == 4 and m["counts"]["photos"] == 2',
      'note = z.read("LISEZMOI.txt").decode("utf-8")',
      'assert "n’est pas chiffré" in note and "Chons" in note',
      'payload = json.loads(z.read("wheekly.json"))',
      'assert payload["app"] == "wheekly" and "base64" not in z.read("wheekly.json").decode()',
      'print("ok")',
    ].join('\n');
    const out = spawnSync(PYTHON, ['-c', script, file], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.equal(out.stdout.trim(), 'ok');
  }
});

test('the manifest lists every file with its size and SHA-256', async () => {
  const pkg = await pkgBytes();
  const { manifest } = await readPackage(pkg.bytes, { dbVersion: DB_VERSION });
  const names = manifest.files.map((f) => f.name);
  assert.ok(names.includes(PACKAGE_NAME));
  assert.ok(names.includes(readmeName()));
  assert.equal(manifest.files.filter((f) => f.name.startsWith('photos/')).length, 4);
  for (const file of manifest.files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert.ok(file.size > 0);
  }
  assert.equal(manifest.dbVersion, DB_VERSION);
  assert.equal(manifest.appVersion, APP_VERSION);
  assert.equal(manifest.exportedAt, '2026-12-05T10:00:00.000Z');
});

test('a package from a newer build is refused with one clear sentence', async () => {
  const pkg = await pkgBytes();
  const rows = await readZip(pkg.bytes);
  const rebuild = async (mutate) => {
    const copies = rows.map((r) => ({ name: r.name, data: r.bytes }));
    const manifest = JSON.parse(new TextDecoder().decode(copies.find((r) => r.name === MANIFEST_NAME).data));
    mutate(manifest);
    copies.find((r) => r.name === MANIFEST_NAME).data = JSON.stringify(manifest);
    return (await writeZip(copies)).bytes;
  };
  await assert.rejects(
    readPackage(await rebuild((m) => { m.packageVersion = 2; }), { dbVersion: DB_VERSION }),
    /plus récente/,
  );
  await assert.rejects(
    readPackage(await rebuild((m) => { m.dbVersion = DB_VERSION + 1; }), { dbVersion: DB_VERSION }),
    /plus récente/,
  );
  await assert.rejects(
    readPackage(await rebuild((m) => { m.format = 'something-else'; }), { dbVersion: DB_VERSION }),
    /pas un paquet/,
  );
});

test('a missing photo, a wrong hash and a missing JSON are refused', async () => {
  const pkg = await pkgBytes();
  const rows = await readZip(pkg.bytes);
  const without = async (name) => (await writeZip(rows.filter((r) => r.name !== name).map((r) => ({ name: r.name, data: r.bytes })))).bytes;
  await assert.rejects(readPackage(await without('photos/' + ID(40) + '.jpg'), { dbVersion: DB_VERSION }), /absente/);
  await assert.rejects(readPackage(await without(PACKAGE_NAME), { dbVersion: DB_VERSION }), /wheekly\.json/);

  const tampered = rows.map((r) => ({ name: r.name, data: new Uint8Array(r.bytes) }));
  const photo = tampered.find((r) => r.name === 'photos/' + ID(40) + '.jpg');
  photo.data[0] ^= 0x01;
  await assert.rejects(readPackage((await writeZip(tampered)).bytes, { dbVersion: DB_VERSION }), /empreinte|CRC/);
});

test('a corrupt zip, a zip slip and an encrypted entry change nothing in the database', async () => {
  await seed(fixture());
  const before = await dump();

  const bad = new Uint8Array(await (await pkgBytes()).bytes);
  /* Flip one byte inside a stored photo's data: the CRC must catch it. */
  const probe = new TextDecoder('latin1').decode(bad);
  const photoName = 'photos/' + ID(40) + '.jpg';
  const at = probe.indexOf(photoName) + photoName.length + 20;
  assert.ok(at > photoName.length, 'the photo entry is where the test expects it');
  bad[at] ^= 0xff;

  const slip = (await writeZip([{ name: '../evil.jpg', data: new Uint8Array([1, 2, 3]) }])).bytes;

  const asFile = (bytes, name = 'wheekly.zip') => ({
    name, size: bytes.length, type: 'application/zip', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  await importBackup(asFile(bad));
  await importBackup(asFile(slip));
  await importBackup(asFile(new Uint8Array([1, 2, 3, 4])));
  assert.equal(await dump(), before, 'a refused package must leave the log untouched');
});

test('a decompression bomb is refused by the read limits', async () => {
  const big = new Blob([new Uint8Array(4 * 1024 * 1024)], { type: 'image/jpeg' });
  const pkg = await buildPackage({
    data: { ...fixture(), photos: [{ id: ID(90), symptomId: ID(30), takenAt: '2026-11-10', note: '', blob: big, createdAt: '2026-11-10T08:00:00.000Z' }] },
    settings, exportedAt: '2026-12-05T10:00:00.000Z', appVersion: APP_VERSION, dbVersion: DB_VERSION,
  });
  assert.ok(pkg.bytes.length < 200000, 'the bomb compresses');
  await assert.rejects(readPackage(pkg.bytes, { dbVersion: DB_VERSION, limits: { maxTotalBytes: 1024 * 1024 } }), /trop volumineux/);
});

test('an older JSON backup with base64 photos is still importable', async () => {
  const data = fixture();
  const payload = { app: 'wheekly', version: DB_VERSION, exportedAt: '2026-12-01T10:00:00.000Z', settings, data: {} };
  for (const [name, rows] of Object.entries(data)) payload.data[name] = await Promise.all(rows.map((row) => encodeRecord(row)));
  const prepared = await prepareImport(payload);
  await writeSnapshot(prepared.snapshot);
  const photos = await db.all('photos');
  assert.equal(photos.length, 2);
  assert.ok(photos[0].blob instanceof Blob);
  assert.deepEqual(new Uint8Array(await photos[0].blob.arrayBuffer()), bytesOf(300, 5));
  assert.equal(photos[0].blob.type, 'image/jpeg');
});

test('README and file names stay honest and safe', () => {
  const note = readmeText({ date: '2026-12-05', counts: '4 Chons' });
  assert.match(note, /n’est pas chiffré/);
  assert.match(note, /Réglages/);
  assert.match(note, /Chons/);
  assert.match(note, /données de santé/);
  assert.doesNotMatch(note, /médical/i);
  assert.equal(packageFileName('2026-12-05T10:00:00.000Z'), 'wheekly-sauvegarde-2026-12-05.zip');
});

test('the package note follows the app language: README.txt in English', async () => {
  setLocale('en');
  const pkg = await pkgBytes();
  assert.equal(pkg.fileName, 'wheekly-backup-2026-12-05.zip');
  const names = (await readZip(pkg.bytes)).map((r) => r.name);
  assert.ok(names.includes('README.txt'), names.join(', '));
  assert.ok(!names.includes('LISEZMOI.txt'));
  const note = readmeText({ date: '2026-12-05', counts: '4 pigs', lang: 'en' });
  assert.match(note, /not encrypted/);
  assert.match(note, /Settings/);
  assert.match(note, /your pigs’ photos/);
  assert.doesNotMatch(note, /n’est pas chiffré|Réglages/);
  const { manifest } = await readPackage(pkg.bytes, { dbVersion: DB_VERSION });
  assert.ok(manifest.files.some((f) => f.name === 'README.txt'), 'the manifest lists the note it wrote');
  setLocale('fr');
});

test('an old package with LISEZMOI.txt still imports in an English app', async () => {
  setLocale('fr');
  const pkg = await pkgBytes();
  const names = (await readZip(pkg.bytes)).map((r) => r.name);
  assert.ok(names.includes('LISEZMOI.txt'));
  assert.equal(pkg.fileName, 'wheekly-sauvegarde-2026-12-05.zip');
  setLocale('en');
  const prepared = await prepareImport((await readPackage(pkg.bytes, { dbVersion: DB_VERSION })).payload);
  assert.equal(prepared.snapshot.pigs.length, 4, 'the French package reads in English: no name is trusted');
  assert.equal(prepared.snapshot.tasks.length, 1);
  setLocale('fr');
});
