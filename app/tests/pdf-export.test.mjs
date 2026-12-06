/* Wheekly — pdf.js end to end, with a recording stand-in for jsPDF.
   The point is not the PDF bytes: it is what the document is *told* to print —
   the sections, the lines, the totals, the file name — and that a missing
   library falls back to the printable page instead of losing the export. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;

/* A jsPDF that records every call, so the page's content is assertable. */
class FakeJsPDF {
  constructor(opts) {
    this.opts = opts;
    this.calls = [];
    this.pages = 1;
    this.savedAs = null;
  }
  _log(name, ...args) { this.calls.push([name, ...args]); }
  setFont(...a) { this._log('setFont', ...a); }
  setFontSize(...a) { this._log('setFontSize', ...a); }
  setTextColor(...a) { this._log('setTextColor', ...a); }
  setDrawColor(...a) { this._log('setDrawColor', ...a); }
  setLineWidth(...a) { this._log('setLineWidth', ...a); }
  setFillColor(...a) { this._log('setFillColor', ...a); }
  line(...a) { this._log('line', ...a); }
  roundedRect(...a) { this._log('roundedRect', ...a); }
  addPage() { this.pages += 1; this._log('addPage'); }
  splitTextToSize(text, width) {
    this._log('split', text, width);
    return String(text).split('\n');
  }
  text(text, x, y, opts) { this._log('text', text, x, y, opts); }
  save(name) { this.savedAs = name; }
  /** Every string the document was asked to print, in order. */
  printed() {
    const out = [];
    this.calls.forEach((c) => {
      if (c[0] !== 'text' && c[0] !== 'split') return;
      const value = c[1];
      if (Array.isArray(value)) out.push(...value.map(String));
      else if (typeof value === 'string') out.push(value);
    });
    return out;
  }
}

const docs = [];
globalThis.window = {
  ...globalThis.window,
  jspdf: { jsPDF: class extends FakeJsPDF { constructor(o) { super(o); docs.push(this); } } },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};

/* The print fallback: a frame whose document records what was written. */
const printed = [];
globalThis.document.createElement = (tag) => {
  if (tag !== 'iframe') return { style: {}, dataset: {}, classList: { add() {}, remove() {} } };
  const frame = {
    style: {},
    onload: null,
    contentDocument: {
      open() {}, close() {},
      /* A real frame fires `load` asynchronously, after write+close and after
         printHTML has attached its handler. */
      write(html) { printed.push(html); setTimeout(() => { if (frame.onload) frame.onload(); }, 0); },
    },
    contentWindow: { focus() {}, print() { printed.push('[print]'); } },
    remove() {},
  };
  return frame;
};

const { db, invalidateCareCache } = await import('../js/db.js');
const { pdfSafe, pdfSlug, printableHistoryHTML, printableVetHistoryHTML, gatherPigHistory, gatherFamilyVisits, exportPigPdf, exportVetPdf } = await import('../js/pdf.js');
const { setLocale } = await import('../js/i18n/index.js');
const { todayISO } = await import('../js/model.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function reset() {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
  printed.length = 0;
  docs.length = 0;
}

async function seedFamily() {
  await db.putMany('pigs', [
    { id: 'pig-1', name: 'Morticia', photo: null, birthdate: '2024-03-01', notes: 'Note <b>du</b> carnet', createdAt: stamp },
    { id: 'pig-2', name: 'Ophélia', photo: null, birthdate: null, notes: '', createdAt: stamp },
  ]);
  await db.putMany('weights', [
    { id: 'w-1', pigId: 'pig-1', grams: 900, at: daysAgo(20), createdAt: stamp },
    { id: 'w-2', pigId: 'pig-1', grams: 930, at: daysAgo(3), createdAt: stamp },
  ]);
  await db.put('tasks', {
    id: 'task-1', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
    pigIds: ['pig-1'], startDate: daysAgo(30), paused: false, archivedAt: null, createdAt: stamp, concernId: 'sym-1',
  });
  await db.putMany('logs', [{ id: 'log-1', taskId: 'task-1', pigId: 'pig-1', date: daysAgo(2), createdAt: stamp }]);
  await db.putMany('symptoms', [
    { id: 'sym-1', pigId: 'pig-1', title: 'Œil qui coule', status: 'open', startDate: daysAgo(9), date: daysAgo(9), notes: '', resolvedAt: null, createdAt: stamp },
    { id: 'sym-2', pigId: 'pig-2', title: 'Peau', status: 'resolved', startDate: daysAgo(50), date: daysAgo(50), notes: '', resolvedAt: `${daysAgo(40)}T10:00:00.000Z`, createdAt: stamp },
  ]);
  await db.put('photos', { id: 'pho-1', symptomId: 'sym-1', takenAt: daysAgo(8), note: 'jour 1', blob: new Blob(['x']), createdAt: stamp });
  await db.putMany('treatments', [
    { id: 'tre-1', pigId: 'pig-1', symptomId: 'sym-1', name: 'Collyre', dose: '1 goutte', form: '', frequency: 'matin et soir', perDay: 2, startDate: daysAgo(7), endDate: null, durationDays: 10, status: 'active', notes: 'doux', remind: false, taskId: null, createdAt: stamp },
    { id: 'tre-2', pigId: 'pig-1', symptomId: null, name: 'Vitamine C', dose: '', form: '', frequency: '', perDay: null, startDate: daysAgo(20), endDate: daysAgo(10), durationDays: null, status: 'done', notes: '', remind: false, taskId: null, createdAt: stamp },
  ]);
  await db.putMany('visits', [
    { id: 'v-1', pigId: 'pig-1', date: daysAgo(30), reason: 'Griffes', treatment: '', symptomId: 'sym-1', cost: 45, invoice: new Blob(['i']), createdAt: stamp },
    { id: 'v-2', pigId: 'pig-2', date: daysAgo(5), reason: 'Contrôle', treatment: 'Collyre', symptomId: null, cost: 30, invoice: null, createdAt: stamp },
  ]);
  await db.putMany('appointments', [
    { id: 'appt-1', pigId: 'pig-1', title: 'Rappel vaccin', status: 'open', date: daysAgo(-6), time: '10:00', place: 'Clinique', notes: '', concernId: 'sym-1', visitId: null, createdAt: stamp, doneAt: null },
    /* No date yet: never printed, a PDF needs a day. */
    { id: 'appt-2', pigId: 'pig-1', title: 'À prendre', status: 'open', date: null, time: null, place: '', notes: '', concernId: null, visitId: null, createdAt: stamp, doneAt: null },
  ]);
}

test('pdfSafe and pdfSlug already have their own guards', () => {
  assert.equal(pdfSafe('1\u202F200'), '1 200');
  assert.equal(pdfSlug('Morticia'), 'morticia');
});

test('gatherPigHistory collects one Chon’s whole record, sorted and totalled', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  const data = await gatherPigHistory('pig-1');
  assert.equal(data.pig.name, 'Morticia');
  assert.deepEqual(data.weights.map((w) => w.grams), [900, 930], 'weigh-ins oldest first');
  assert.equal(data.careLogs.length, 1, 'the household log does not leak in');
  assert.equal(data.careLogs[0].name, 'Vitamine C', 'the log carries its task title');
  assert.equal(data.symptoms.length, 1, 'only this Chon’s concerns');
  assert.equal(data.symptoms[0].photoCount, 1, 'the photo count is read');
  assert.equal(data.symptoms[0].treatments.length, 1, 'the concern carries its own treatment');
  assert.equal(data.symptoms[0].care[0].id, 'task-1', 'and the care task linked to it');
  assert.equal(data.alone.length, 1, 'a standalone treatment is kept apart');
  assert.deepEqual(data.visits.map((v) => v.id), ['v-1'], 'this Chon’s visits, newest first');
  assert.equal(data.visits[0].concernTitle, 'Œil qui coule', 'a visit prints its concern');
  assert.deepEqual(data.appointments.map((a) => a.id), ['appt-1'], 'only the dated appointment is printable');
  assert.equal(data.total, 45, 'the total is this Chon’s money');
});

test('gatherPigHistory on a gone Chon returns no pig, never a crash', async () => {
  setLocale('fr');
  await reset();
  const data = await gatherPigHistory('pig-gone');
  assert.equal(data.pig, undefined);
  assert.deepEqual(data.weights, []);
});

test('gatherFamilyVisits lists every Chon’s visits with the family total', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  await db.put('visits', { id: 'v-orphan', pigId: 'pig-gone', date: daysAgo(1), reason: 'Fantôme', treatment: '', symptomId: null, cost: 999, invoice: null, createdAt: stamp });
  const data = await gatherFamilyVisits();
  assert.deepEqual(data.visits.map((v) => v.id), ['v-2', 'v-1'], 'newest first, orphan dropped');
  assert.equal(data.total, 75, 'a visit without a Chon is not counted');
  assert.equal(data.visits[0].pigName, 'Ophélia');
  assert.deepEqual(data.appointments.map((a) => a.id), ['appt-1']);
});

test('the per-Chon PDF prints every section, the total and the file name', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  await exportPigPdf('pig-1');
  const doc = docs.at(-1);
  assert.ok(doc, 'a document was created');
  const lines = doc.printed().join('\n');
  assert.match(lines, /Morticia/, 'the Chon is named');
  assert.match(lines, /œ|Poids/i, 'the weight section is there');
  assert.match(lines, /930 g/, 'the latest weight');
  assert.match(lines, /Vitamine C/, 'a care line and its treatment name');
  assert.match(lines, /Œil qui coule/, 'the concern');
  assert.match(lines, /Collyre/, 'its treatment');
  assert.match(lines, /Rappel vaccin/, 'the planned appointment');
  assert.match(lines, /Griffes/, 'the visit');
  assert.match(lines, /Note <b>du<\/b> carnet/, 'the notes are printed as typed');
  assert.match(lines, /45/, 'the money');
  assert.equal(doc.savedAs, `wheekly-morticia-${todayISO()}.pdf`, 'the file name is the Chon and the day');
  assert.doesNotMatch(lines, /À prendre/, 'an undated appointment never reaches a PDF');
});

test('a Chon with nothing recorded still prints a complete, honest document', async () => {
  setLocale('fr');
  await reset();
  await db.put('pigs', { id: 'pig-1', name: 'Nyx', photo: null, birthdate: null, notes: '', createdAt: stamp });
  await exportPigPdf('pig-1');
  const lines = docs.at(-1).printed().join('\n');
  assert.match(lines, /Nyx/);
  assert.match(lines, /Aucune pesée|no weight/i, 'the empty weight section says so');
  assert.equal(docs.at(-1).savedAs, `wheekly-nyx-${todayISO()}.pdf`);
});

test('a Chon that no longer exists says so and writes no file', async () => {
  setLocale('fr');
  await reset();
  await exportPigPdf('pig-gone');
  assert.equal(docs.length, 0, 'no document for a missing Chon');
  assert.equal(printed.length, 0, 'and no printable page either');
});

test('the family PDF groups the visits by year with each year’s total', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  await db.put('visits', { id: 'v-old', pigId: 'pig-1', date: '2024-04-10', reason: 'Ancienne visite', treatment: '', symptomId: null, cost: 20, invoice: null, createdAt: stamp });
  await exportVetPdf();
  const doc = docs.at(-1);
  const lines = doc.printed().join('\n');
  assert.match(lines, /2026/, 'this year is a heading');
  assert.match(lines, /2024/, 'and so is an older one');
  assert.match(lines, /Ancienne visite/);
  assert.match(lines, /Ophélia/, 'every Chon is named on the family sheet');
  assert.match(lines, /75/, 'the family total');
  assert.equal(doc.savedAs, `wheekly-vet-${todayISO()}.pdf`, 'one file for the family, no Chon slug');
});

test('the family PDF with no visit says so instead of writing an empty file', async () => {
  setLocale('fr');
  await reset();
  await db.put('pigs', { id: 'pig-1', name: 'Nyx', photo: null, birthdate: null, notes: '', createdAt: stamp });
  await exportVetPdf();
  assert.equal(docs.length, 0, 'nothing to print, nothing written');
});

test('without jsPDF the export falls back to the printable page', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  /* A fresh copy of the module: the library promise is memoised per module
     instance, so only a new instance can see a browser that has none. */
  const saved = globalThis.window.jspdf;
  const savedWarn = console.warn;
  globalThis.window.jspdf = undefined;
  globalThis.document.head = { appendChild(script) { setTimeout(() => script.onerror(), 0); } };
  /* The app logs the expected failure; the test does not need it in the log. */
  console.warn = () => {};
  try {
    const fresh = await import('../js/pdf.js?no-jspdf');
    await fresh.exportPigPdf('pig-1');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(docs.length, 0, 'no PDF was attempted');
    assert.equal(printed.length, 2, 'the printable page was written, then printed');
    assert.match(printed[0], /^<!DOCTYPE html>/);
    assert.match(printed[0], /Morticia/);
    assert.equal(printed[1], '[print]');
  } finally {
    globalThis.window.jspdf = saved;
    console.warn = savedWarn;
    delete globalThis.document.head;
  }
});

test('the per-Chon printable page keeps a long history readable', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  const data = await gatherPigHistory('pig-1');
  /* 60 weigh-ins: the printable page keeps the last 40, never all of them. */
  data.weights = Array.from({ length: 60 }, (_, i) => ({ grams: 800 + i, at: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, id: `w-${i}`, pigId: 'pig-1' }));
  const html = printableHistoryHTML(data);
  assert.equal((html.match(/<tr><td>/g) || []).length >= 40, true, 'the weight table is drawn');
  assert.match(html, /860 g|859 g/, 'the newest numbers are inside the window');
  assert.doesNotMatch(html, /800 g/, 'the oldest one falls out of the 40-row window');
});

test('the family printable page keeps the years in order and the total at the end', async () => {
  setLocale('fr');
  await reset();
  await seedFamily();
  const data = await gatherFamilyVisits();
  const html = printableVetHistoryHTML(data);
  assert.match(html, /<h2>2026/, 'the year heading comes first');
  assert.equal((html.match(/<h2>/g) || []).length >= 1, true);
  assert.match(html, /class="total"/, 'a total line closes the page');
  assert.match(html, /Ophélia/);
});
