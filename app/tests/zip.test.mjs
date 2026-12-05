/* Wheekly — zip.js
   A backup archive is read back by the same build that wrote it, so the risk
   is not exotic ZIP features but the opposite: a writer that only its own
   reader accepts. Everything here is therefore checked twice — once through
   `readZip`, once through an independent decoder (`unzip -t` and Python's
   `zipfile`) reading the bytes off disk. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  crc32, writeZip, readZip, isSafeName, dosDateTime, sha256Hex, toBytes,
} from '../js/zip.js';
import { setLocale, t } from '../js/i18n/index.js';

setLocale('fr');

/* The host ships without `unzip`; the extracted copy lives in the scratch
   directory. Skip nothing silently: if a tool is there, it must pass. */
const UNZIP = process.env.WHEEKLY_UNZIP || path.join(os.homedir(), '.hermes/cache/scratch/unziptool/root/usr/bin/unzip');
const hasUnzip = fs.existsSync(UNZIP);
const PYTHON = process.env.PYTHON || 'python3';
const hasPython = spawnSync(PYTHON, ['-c', 'import zipfile'], { encoding: 'utf8' }).status === 0;

function tmpFile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheekly-zip-'));
  return path.join(dir, name);
}

const text = (s) => new TextEncoder().encode(s);
const photoA = new Uint8Array(2048).map((_, i) => (i * 37 + 11) & 0xff);
const photoB = new Uint8Array(64).map((_, i) => i & 0xff);

test('CRC-32 matches the reference value', () => {
  assert.equal(crc32(text('123456789')) >>> 0, 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  /* Same seed-free contract as a fresh run for an empty second half. */
  assert.equal(crc32(new Uint8Array(0), crc32(text('abc'))), crc32(text('abc')));
});

test('DOS date and time stay inside the format, years clamped', () => {
  const stamp = dosDateTime(new Date(2026, 11, 5, 14, 33, 20));
  assert.equal(stamp.date >> 9, 2026 - 1980);
  assert.equal((stamp.date >> 5) & 15, 12);
  assert.equal(stamp.date & 31, 5);
  assert.equal((stamp.time >> 11) & 31, 14);
  assert.equal((stamp.time >> 5) & 63, 33);
  assert.equal((stamp.time & 31) * 2, 20);
  assert.equal(dosDateTime(new Date(1970, 0, 1)).date >> 9, 0, 'before 1980 clamps to 1980');
});

test('a written archive reads back entry for entry', async () => {
  const { bytes, method } = await writeZip([
    { name: 'wheekly.json', data: text('{"app":"wheekly"}') },
    { name: 'photos/photo-a.jpg', data: photoA },
    { name: 'photos/photo-b.png', data: photoB },
    { name: 'LISEZMOI.txt', data: text('Bonjour à toi') },
  ]);
  assert.ok(['store', 'deflate'].includes(method));
  const rows = await readZip(bytes);
  assert.deepEqual(rows.map((r) => r.name), ['wheekly.json', 'photos/photo-a.jpg', 'photos/photo-b.png', 'LISEZMOI.txt']);
  assert.equal(new TextDecoder().decode(rows[0].bytes), '{"app":"wheekly"}');
  assert.deepEqual(rows[1].bytes, photoA);
  assert.deepEqual(rows[2].bytes, photoB);
  assert.equal(new TextDecoder().decode(rows[3].bytes), 'Bonjour à toi');
});

test('UTF-8 names are flagged bit 11 and survive accents', async () => {
  const { bytes } = await writeZip([{ name: 'photos/été-à-la-plage.jpg', data: photoB }]);
  const nameEnd = bytes.indexOf(0) === -1 ? bytes.length : 0;
  /* Local header flags live at bytes 6..7 of the first local header. */
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint16(6, true) & 0x0800, 0x0800);
  const rows = await readZip(bytes);
  assert.equal(rows[0].name, 'photos/été-à-la-plage.jpg');
  assert.ok(nameEnd >= 0);
});

test('a stored archive is readable by unzip and Python zipfile', { skip: !(hasUnzip || hasPython) }, async () => {
  const { bytes } = await writeZip([
    { name: 'wheekly.json', data: text('{"app":"wheekly","version":4}') },
    { name: 'photos/a.jpg', data: photoA },
    { name: 'LISEZMOI.txt', data: text('Wheekly') },
  ]);
  const file = tmpFile('store.zip');
  fs.writeFileSync(file, bytes);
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
      'names = z.namelist()',
      'assert names == ["wheekly.json", "photos/a.jpg", "LISEZMOI.txt"], names',
      'assert zipfile.ZipFile(sys.argv[1]).read("photos/a.jpg") == open(sys.argv[2], "rb").read()',
      'print("ok")',
    ].join('\n');
    const photoFile = tmpFile('a.jpg');
    fs.writeFileSync(photoFile, photoA);
    const out = spawnSync(PYTHON, ['-c', script, file, photoFile], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.equal(out.stdout.trim(), 'ok');
  }
});

test('a deflated archive is readable by unzip and Python zipfile', { skip: !(hasUnzip || hasPython) }, async () => {
  const plain = new Uint8Array(50000).fill(65);
  const { bytes, method } = await writeZip([{ name: 'photos/big.jpg', data: plain }, { name: 'wheekly.json', data: text('{}') }]);
  assert.equal(method, 'deflate', 'repetitive data must actually compress');
  const file = tmpFile('deflate.zip');
  fs.writeFileSync(file, bytes);
  assert.ok(bytes.length < plain.length / 10, 'the archive stays small');
  if (hasUnzip) {
    const out = spawnSync(UNZIP, ['-t', file], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
  }
  if (hasPython) {
    const script = [
      'import sys, zipfile',
      'z = zipfile.ZipFile(sys.argv[1])',
      'assert z.testzip() is None',
      'assert z.read("photos/big.jpg") == b"A" * 50000',
      'assert z.getinfo("photos/big.jpg").compress_type == zipfile.ZIP_DEFLATED',
      'print("ok")',
    ].join('\n');
    const out = spawnSync(PYTHON, ['-c', script, file], { encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.equal(out.stdout.trim(), 'ok');
  }
});

test('a flipped byte fails the CRC check', async () => {
  const { bytes } = await writeZip([{ name: 'wheekly.json', data: text('{"app":"wheekly"}') }]);
  const copy = new Uint8Array(bytes);
  /* First local header is 30 bytes + name (20) → data starts at 50. */
  copy[50] ^= 0xff;
  await assert.rejects(readZip(copy), /CRC|abîmé/);
});

test('a truncated archive is refused, never half-read', async () => {
  const { bytes } = await writeZip([{ name: 'a.txt', data: text('hello') }]);
  await assert.rejects(readZip(bytes.slice(0, bytes.length - 10)), /tronqué|abîmé|ZIP/);
  await assert.rejects(readZip(text('not a zip at all, definitely not')), /ZIP/);
});

test('zip slip is refused: parent, absolute and drive paths', async () => {
  for (const name of ['../evil.jpg', 'photos/../../evil.jpg', '/etc/passwd', 'C:/x.jpg', 'photos\\evil.jpg']) {
    assert.equal(isSafeName(name), false, name);
  }
  assert.equal(isSafeName('photos/a.jpg'), true);
  assert.equal(isSafeName('LISEZMOI.txt'), true);
  const { bytes } = await writeZip([{ name: '../evil.jpg', data: text('x') }]);
  await assert.rejects(readZip(bytes), /chemin dangereux/);
});

test('an encrypted entry is refused', async () => {
  const { bytes } = await writeZip([{ name: 'a.txt', data: text('secret') }]);
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer);
  /* Set bit 0 (encrypted) in the local and central headers. */
  view.setUint16(6, view.getUint16(6, true) | 0x0001, true);
  let start = 0;
  for (;;) {
    const sig = view.getUint32(start, true);
    if (sig === 0x02014b50) { view.setUint16(start + 8, view.getUint16(start + 8, true) | 0x0001, true); break; }
    start += 1;
  }
  await assert.rejects(readZip(copy), /chiffrée/);
});

test('a decompression bomb is stopped while inflating', async () => {
  const huge = new Uint8Array(4 * 1024 * 1024); /* deflates to a few KB */
  const { bytes } = await writeZip([{ name: 'bomb.bin', data: huge }]);
  assert.ok(bytes.length < 100000);
  await assert.rejects(readZip(bytes, { maxTotalBytes: 1024 * 1024 }), /trop volumineux/);
});

test('too many entries and duplicate names are refused', async () => {
  const entries = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.txt`, data: text(String(i)) }));
  const { bytes } = await writeZip(entries);
  await assert.rejects(readZip(bytes, { maxEntries: 3 }), /trop de fichiers/);
  await assert.rejects(writeZip([{ name: 'same.txt', data: text('a') }, { name: 'same.txt', data: text('b') }]), /deux fois/);
});

test('sha256Hex matches the known digest of "abc"', async () => {
  assert.equal(await sha256Hex(text('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('toBytes accepts strings, views and ArrayBuffers', () => {
  assert.deepEqual(toBytes('ab'), new Uint8Array([97, 98]));
  assert.deepEqual(toBytes(new Uint8Array([1, 2])), new Uint8Array([1, 2]));
  const buffer = new Uint8Array([3, 4]).buffer;
  assert.deepEqual(toBytes(buffer), new Uint8Array([3, 4]));
});

test('zip errors exist in French and English', () => {
  setLocale('en');
  assert.match(t('zip.unsafe_path', { name: 'x' }), /unsafe/);
  setLocale('fr');
  assert.match(t('zip.unsafe_path', { name: 'x' }), /dangereux/);
});

test('a damaged deflate stream is refused in French, never with the engine wording', async () => {
  const big = new Uint8Array(20000).fill(66);
  const { bytes, method } = await writeZip([{ name: 'photos/abime.jpg', data: big }]);
  assert.equal(method, 'deflate');
  const copy = new Uint8Array(bytes);
  const nameAt = new TextDecoder('latin1').decode(copy).indexOf('photos/abime.jpg');
  copy[nameAt + 'photos/abime.jpg'.length + 20] ^= 0xff;
  await assert.rejects(readZip(copy), (err) => {
    assert.doesNotMatch(err.message, /compressed data|invalid code/i);
    assert.match(err.message, /abîmé|incohérent|CRC|illisible/);
    return true;
  });
});
