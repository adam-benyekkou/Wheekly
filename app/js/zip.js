/* Wheekly — zip.js
   A small ZIP reader/writer with no dependency and no DOM.

   Why hand-rolled: the app ships without npm, and the backup package needs a
   real archive (photos as real files, not base64). Only what we write is read
   back: stored (method 0) and deflate-raw (method 8), no ZIP64, no encryption,
   no multi-disk. Everything else is refused with a readable French message.

   Safety on read: entry names are checked against zip-slip (`..`, absolute,
   drive letters, backslashes), encrypted entries are refused, the number of
   entries and the inflated size are capped, and every entry's CRC-32 is
   verified before its bytes are handed out. */
import { t } from './i18n/index.js';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const FLAG_ENCRYPTED = 0x0001;
const MAX_32 = 0xffffffff;
const LIMIT_BYTES = 4 * 1024 * 1024 * 1024; /* ZIP without ZIP64 tops out here */

let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
  }
  return CRC_TABLE;
}

/** CRC-32 of a byte array, as an unsigned 32-bit integer. */
export function crc32(bytes, seed = 0) {
  const table = crcTable();
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time words; years outside 1980–2107 are clamped. */
export function dosDateTime(date = new Date()) {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time: ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() / 2) & 31),
    date: (((year - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31),
  };
}

export function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === 'string') return new TextEncoder().encode(input);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new Error(t('zip.bad_input'));
}

/** Deflate-raw when the engine offers it; null asks the writer to store. */
async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const out = new Uint8Array(await new Response(stream).arrayBuffer());
    return out.length < bytes.length ? out : null;
  } catch {
    return null;
  }
}

async function inflateRaw(bytes, limit) {
  if (typeof DecompressionStream === 'undefined') {
    const err = new Error(t('zip.no_inflate'));
    err.code = 'zip.no_inflate';
    throw err;
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    /* A bomb is stopped while it inflates, not after it filled memory. */
    if (total > limit) {
      try { await reader.cancel(); } catch { /* already closed */ }
      const err = new Error(t('zip.bomb'));
      err.code = 'zip.bomb';
      throw err;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

function extForType(type) {
  if (type === 'image/png') return 'png';
  if (type === 'image/webp') return 'webp';
  return 'jpg';
}

/**
 * Build a ZIP archive.
 * @param {Array<{name: string, data?: Uint8Array|string}>} entries
 * @param {{compress?: boolean, date?: Date}} options
 * @returns {Promise<{bytes: Uint8Array, method: 'deflate'|'store', entries: Array}>}
 */
export async function writeZip(entries, { compress = true, date = new Date() } = {}) {
  if (!Array.isArray(entries) || !entries.length) throw new Error(t('zip.empty'));
  const stamp = dosDateTime(date);
  const seen = new Set();
  const prepared = [];
  let localSize = 0;
  for (const entry of entries) {
    const name = String(entry.name || '');
    if (!name) throw new Error(t('zip.bad_name'));
    if (seen.has(name)) throw new Error(t('zip.duplicate', { name }));
    seen.add(name);
    const data = toBytes(entry.data == null ? '' : entry.data);
    if (name.length > 0xffff) throw new Error(t('zip.bad_name'));
    const compressed = compress ? await deflateRaw(data) : null;
    const body = compressed || data;
    prepared.push({
      name,
      nameBytes: new TextEncoder().encode(name),
      data,
      body,
      method: compressed ? 8 : 0,
      crc: crc32(data),
    });
    localSize += 30 + name.length + body.length;
    if (localSize > LIMIT_BYTES) throw new Error(t('zip.too_big'));
  }

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let anyDeflated = false;
  for (const entry of prepared) {
    if (entry.method === 8) anyDeflated = true;
    const local = new Uint8Array(30 + entry.nameBytes.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, SIG_LOCAL, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, FLAG_UTF8, true);
    view.setUint16(8, entry.method, true);
    view.setUint16(10, stamp.time, true);
    view.setUint16(12, stamp.date, true);
    view.setUint32(14, entry.crc, true);
    view.setUint32(18, entry.body.length, true);
    view.setUint32(22, entry.data.length, true);
    view.setUint16(26, entry.nameBytes.length, true);
    view.setUint16(28, 0, true);
    local.set(entry.nameBytes, 30);
    localParts.push(local, entry.body);

    const central = new Uint8Array(46 + entry.nameBytes.length);
    const cview = new DataView(central.buffer);
    cview.setUint32(0, SIG_CENTRAL, true);
    cview.setUint16(4, 20, true);
    cview.setUint16(6, 20, true);
    cview.setUint16(8, FLAG_UTF8, true);
    cview.setUint16(10, entry.method, true);
    cview.setUint16(12, stamp.time, true);
    cview.setUint16(14, stamp.date, true);
    cview.setUint32(16, entry.crc, true);
    cview.setUint32(20, entry.body.length, true);
    cview.setUint32(24, entry.data.length, true);
    cview.setUint16(28, entry.nameBytes.length, true);
    cview.setUint16(30, 0, true);
    cview.setUint16(32, 0, true);
    cview.setUint16(34, 0, true);
    cview.setUint16(36, 0, true);
    cview.setUint32(38, 0, true);
    cview.setUint32(42, offset, true);
    central.set(entry.nameBytes, 46);
    centralParts.push(central);

    offset += local.length + entry.body.length;
    if (offset > LIMIT_BYTES) throw new Error(t('zip.too_big'));
  }

  const centralSize = centralParts.reduce((n, part) => n + part.length, 0);
  const end = new Uint8Array(22);
  const eview = new DataView(end.buffer);
  eview.setUint32(0, SIG_END, true);
  eview.setUint16(4, 0, true);
  eview.setUint16(6, 0, true);
  eview.setUint16(8, prepared.length, true);
  eview.setUint16(10, prepared.length, true);
  eview.setUint32(12, centralSize, true);
  eview.setUint32(16, offset, true);
  eview.setUint16(20, 0, true);

  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of localParts) { out.set(part, at); at += part.length; }
  for (const part of centralParts) { out.set(part, at); at += part.length; }
  out.set(end, at);

  return {
    bytes: out,
    method: anyDeflated ? 'deflate' : 'store',
    entries: prepared.map((entry) => ({ name: entry.name, size: entry.data.length, compressedSize: entry.body.length, crc: entry.crc, method: entry.method })),
  };
}

/** Is this name safe to join under an extraction root? */
export function isSafeName(name) {
  const raw = String(name || '');
  if (!raw || raw.length > 400) return false;
  if (raw.charCodeAt(0) === 0) return false;
  if (raw.includes('\0')) return false;
  if (raw.startsWith('/') || raw.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(raw)) return false;
  if (raw.includes('\\')) return false;
  return !raw.split('/').some((part) => part === '..' || part === '.');
}

function readU16(view, at, limit) {
  if (at + 2 > limit) throw new Error(t('zip.truncated'));
  return view.getUint16(at, true);
}
function readU32(view, at, limit) {
  if (at + 4 > limit) throw new Error(t('zip.truncated'));
  return view.getUint32(at, true);
}

function findEnd(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stop = Math.max(0, bytes.length - 65557);
  for (let at = bytes.length - 22; at >= stop; at--) {
    if (view.getUint32(at, true) === SIG_END) return at;
  }
  throw new Error(t('zip.not_zip'));
}

/**
 * Read a ZIP archive into memory.
 * @param {Uint8Array} input
 * @param {{maxEntries?: number, maxTotalBytes?: number, maxEntryBytes?: number}} limits
 * @returns {Promise<Array<{name: string, bytes: Uint8Array, size: number}>>}
 */
export async function readZip(input, { maxEntries = 2000, maxTotalBytes = 512 * 1024 * 1024, maxEntryBytes = 64 * 1024 * 1024 } = {}) {
  const bytes = toBytes(input);
  if (bytes.length < 22) throw new Error(t('zip.not_zip'));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endAt = findEnd(bytes);
  const count = readU16(view, endAt + 10, bytes.length);
  const cdSize = readU32(view, endAt + 12, bytes.length);
  const cdAt = readU32(view, endAt + 16, bytes.length);
  if (count === 0xffff || cdSize === MAX_32 || cdAt === MAX_32) throw new Error(t('zip.zip64'));
  if (count > maxEntries) throw new Error(t('zip.too_many_entries', { n: maxEntries }));
  if (!count) throw new Error(t('zip.empty'));
  if (cdAt + cdSize > bytes.length) throw new Error(t('zip.truncated'));

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const rows = [];
  const names = new Set();
  let at = cdAt;
  for (let i = 0; i < count; i++) {
    if (readU32(view, at, bytes.length) !== SIG_CENTRAL) throw new Error(t('zip.truncated'));
    const flags = readU16(view, at + 8, bytes.length);
    const method = readU16(view, at + 10, bytes.length);
    const crc = readU32(view, at + 16, bytes.length);
    const compSize = readU32(view, at + 20, bytes.length);
    const rawSize = readU32(view, at + 24, bytes.length);
    const nameLen = readU16(view, at + 28, bytes.length);
    const extraLen = readU16(view, at + 30, bytes.length);
    const commentLen = readU16(view, at + 32, bytes.length);
    const localAt = readU32(view, at + 42, bytes.length);
    if (at + 46 + nameLen + extraLen + commentLen > bytes.length) throw new Error(t('zip.truncated'));
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;

    if (flags & FLAG_ENCRYPTED) throw new Error(t('zip.encrypted', { name }));
    if (!isSafeName(name)) throw new Error(t('zip.unsafe_path', { name }));
    if (names.has(name)) throw new Error(t('zip.duplicate', { name }));
    names.add(name);
    if (rawSize === MAX_32 || compSize === MAX_32) throw new Error(t('zip.zip64'));

    if (readU32(view, localAt, bytes.length) !== SIG_LOCAL) throw new Error(t('zip.truncated'));
    const localNameLen = readU16(view, localAt + 26, bytes.length);
    const localExtraLen = readU16(view, localAt + 28, bytes.length);
    const dataAt = localAt + 30 + localNameLen + localExtraLen;
    if (dataAt + compSize > bytes.length) throw new Error(t('zip.truncated'));
    const body = bytes.subarray(dataAt, dataAt + compSize);

    let data;
    if (method === 0) {
      if (compSize !== rawSize) throw new Error(t('zip.bad_entry', { name }));
      data = body;
    } else if (method === 8) {
      try {
        data = await inflateRaw(body, Math.min(maxEntryBytes, maxTotalBytes));
      } catch (err) {
        /* A browser-level deflate error is English and technical: never show
           it. Our own guards keep their message. */
        if (err && err.code === 'zip.bomb') throw err;
        if (err && err.code === 'zip.no_inflate') throw err;
        throw new Error(t('zip.bad_compress', { name }));
      }
    } else {
      throw new Error(t('zip.bad_method', { name, method }));
    }
    if (data.length > maxEntryBytes) throw new Error(t('zip.entry_too_big', { name }));
    if (data.length !== rawSize) throw new Error(t('zip.bad_entry', { name }));
    if (crc32(data) !== crc) throw new Error(t('zip.bad_crc', { name }));

    rows.push({ name, bytes: data, size: data.length });
    const total = rows.reduce((n, row) => n + row.size, 0);
    if (total > maxTotalBytes) throw new Error(t('zip.bomb'));
  }
  return rows;
}

/** Lowercase hex SHA-256, via Web Crypto (browser and Node both have it). */
export async function sha256Hex(bytes) {
  if (!globalThis.crypto || !globalThis.crypto.subtle) throw new Error(t('zip.no_crypto'));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toBytes(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
