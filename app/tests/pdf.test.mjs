/* Wheekly — pdf.js without a browser: the text that goes into a PDF, and the
   printable fallback, must survive exotic names (quotes, line breaks, emoji,
   very long strings) without breaking the markup or the file name. */
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.document = {
  addEventListener() {}, removeEventListener() {},
  querySelector() { return null; }, querySelectorAll() { return []; },
  getElementById() { return null; }, createElement() { return { style: {}, remove() {} }; },
  documentElement: { lang: 'fr' }, body: { appendChild() {} },
};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };

const { pdfSafe, pdfSlug, printableHistoryHTML, printableVetHistoryHTML } = await import('../js/pdf.js');

const NASTY = 'Choupi "le" <b>grand</b>\n2e ligne 🐹 豚 & Cie';
const LONG = 'Très long nom '.repeat(120);

test('pdfSafe makes a WinAnsi-safe string', () => {
  assert.equal(pdfSafe('1\u202F200 g'), '1 200 g');
  assert.equal(pdfSafe('1\u00A0200 g'), '1 200 g');
  assert.equal(pdfSafe('Et c\u2026'), 'Et c...');
  /* Everything else is left exactly as typed. */
  assert.equal(pdfSafe(NASTY), NASTY);
  assert.equal(pdfSafe(LONG), LONG);
});

test('pdfSlug never yields an empty or unsafe file name', () => {
  assert.equal(pdfSlug('Morticia'), 'morticia');
  assert.equal(pdfSlug('Morticia "La" Belle'), 'morticia-la-belle');
  assert.equal(pdfSlug('Chon 🐹 豚'), 'chon', 'the readable part is kept, the emoji dropped');
  assert.equal(pdfSlug('🐹 豚'), 'pig', 'a name with no ASCII at all still names the file');
  assert.equal(pdfSlug(''), 'pig');
  assert.equal(pdfSlug(null), 'pig');
  assert.match(pdfSlug('../../etc/passwd'), /^[a-z0-9-]+$/);
  assert.ok(pdfSlug(LONG).length > 100, 'a long name still names the file');
});

const DATA = {
  pig: { id: 'pig-1', name: NASTY, birthdate: '2023-04-01', notes: `${NASTY} — note` },
  weights: [{ grams: 950, at: '2026-11-20' }],
  careLogs: [{ date: '2026-11-20', name: NASTY }],
  symptoms: [{ date: '2026-11-01', title: NASTY, photoCount: 2 }],
  visits: [{ date: '2026-10-01', reason: NASTY, treatment: LONG, cost: 42, invoice: null }],
  appointments: [{ date: '2026-12-20', title: NASTY, place: NASTY }],
  total: 42,
};

test('the per-Chon printable page escapes every exotic name', () => {
  const html = printableHistoryHTML(DATA);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(html.includes('&quot;le&quot;'), 'a double quote is escaped');
  assert.ok(html.includes('&lt;b&gt;grand&lt;\/b&gt;'), 'a tag is text, never markup');
  assert.ok(html.includes('🐹 豚'), 'emoji and CJK survive');
  assert.ok(!html.includes('<b>grand</b>'), 'no injected element');
  assert.ok(html.includes('2e ligne'), 'the line break is kept as text');
  assert.ok(html.includes(LONG), 'a very long treatment is printed whole');
  assert.ok(html.includes('<title>Wheekly — '), 'the document has a title');
});

test('the family printable page escapes the reason, the name and the place', () => {
  const html = printableVetHistoryHTML({
    visits: [
      { date: '2026-10-01', pigName: NASTY, reason: NASTY, treatment: '', cost: 42 },
      { date: '2025-02-01', pigName: 'Nyx', reason: LONG, treatment: '', cost: 30 },
    ],
    appointments: [{ date: '2026-12-20', pigName: NASTY, title: NASTY, place: NASTY }],
    total: 72,
  });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.equal((html.match(/&lt;b&gt;grand&lt;\/b&gt;/g) || []).length > 3, true);
  assert.ok(!html.includes('<b>grand</b>'), 'no injected element');
  assert.ok(html.includes('<tr><td>'), 'the table rows are built');
  assert.ok(html.includes(LONG), 'the long reason is printed whole');
});
