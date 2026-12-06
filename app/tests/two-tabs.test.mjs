/* Wheekly — two tabs on the same record, at the FIELD level (C6b).
   Each sheet remembers the values it was mounted with; a save writes only
   the fields the person actually changed, so a rename in tab A and a note in
   tab B both survive. Drives the real actions against the in-memory store. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';
import { formSnapshot, changedFields } from '../js/model.js';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/pigs' };

/* FormData over a plain Map, so a test form needs no DOM. */
class FakeFormData {
  constructor(form) { this.map = form.__fields || new Map(); }
  get(name) {
    const v = this.map.get(name);
    return v === undefined ? null : (Array.isArray(v) ? (v[0] ?? null) : v);
  }
  getAll(name) {
    const v = this.map.get(name);
    if (v === undefined || v === null) return [];
    return Array.isArray(v) ? v : [v];
  }
  entries() { return this.map.entries(); }
  keys() { return this.map.keys(); }
}
globalThis.FormData = FakeFormData;

const { db } = await import('../js/db.js');
const actions = await import('../js/actions.js');

/** One sheet: the values it was mounted with (`initial`) and its state now. */
function sheet(id, initial, now) {
  return {
    dataset: { id },
    __fields: new Map(Object.entries(now)),
    __initial: formSnapshot(Object.entries(initial)),
    querySelector(sel) {
      if (sel.includes('photo') || sel.includes('invoice') || sel.includes('photos')) {
        return { files: [] };
      }
      return null;
    },
  };
}

/** What a browser hands a file input nobody touched: a new, empty File. */
const emptyFile = () => ({ name: '', size: 0, type: '' });

test('changedFields names only the inputs whose value moved (C6b)', () => {
  const at = formSnapshot([['name', 'Morticia'], ['notes', 'a'], ['birthUnknown', null]]);
  const moved = changedFields(at, [['name', 'Morticia Renommée'], ['notes', 'a'], ['birthUnknown', null]]);
  assert.deepEqual([...moved], ['name']);
  assert.equal(changedFields(at, [['name', 'Morticia'], ['notes', 'a'], ['birthUnknown', null]]).size, 0);
  /* Unchecking a box that was absent is a change, checking it back is one too. */
  assert.deepEqual([...changedFields(at, [['name', 'Morticia'], ['notes', 'a'], ['birthUnknown', 'on']])], ['birthUnknown']);
  /* A field that only exists now (another sheet added it) counts as changed. */
  assert.deepEqual([...changedFields(at, [['name', 'Morticia'], ['notes', 'a'], ['birthUnknown', null], ['icon', 'heart']])], ['icon']);
});

test('two sheets on one Chon: rename in A survives the notes save in B (C6)', async () => {
  await db.put('pigs', {
    id: 'pig-00000001', name: 'Morticia', photo: null, birthdate: '2020-01-01',
    notes: 'note initiale', createdAt: '2020-01-01T00:00:00.000Z',
  });
  const opening = { name: 'Morticia', photo: '', birthdate: '2020-01-01', notes: 'note initiale', birthUnknown: null };

  /* Sheet A was opened on the same values, then renamed. */
  await actions.savePig(sheet('pig-00000001', opening, { ...opening, name: 'Morticia Renommée' }));
  let pig = await db.get('pigs', 'pig-00000001');
  assert.equal(pig.name, 'Morticia Renommée');

  /* Sheet B never saw the rename: it only typed in the notes. */
  await actions.savePig(sheet('pig-00000001', opening, { ...opening, notes: 'note écrite dans B' }));
  pig = await db.get('pigs', 'pig-00000001');
  assert.equal(pig.notes, 'note écrite dans B', 'the note from B is stored');
  assert.equal(pig.name, 'Morticia Renommée', 'the rename from A must survive B');
  assert.equal(pig.birthdate, '2020-01-01');
  assert.equal(pig.createdAt, '2020-01-01T00:00:00.000Z');
});

test('two sheets on one concern: title in A survives the note save in B (C6)', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Nyx', photo: null, notes: '', createdAt: '2020-01-01T00:00:00.000Z' });
  await db.put('symptoms', {
    id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open',
    startDate: '2026-12-01', date: '2026-12-01', notes: 'au départ', resolvedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  const opening = { title: 'Œil', date: '2026-12-01', notes: 'au départ' };
  await actions.saveSymptom(sheet('sym-00000001', opening, { ...opening, title: 'Œil gauche' }));
  await actions.saveSymptom(sheet('sym-00000001', opening, { ...opening, notes: 'vu le veto' }));
  const sym = await db.get('symptoms', 'sym-00000001');
  assert.equal(sym.title, 'Œil gauche', 'the title from A must survive B');
  assert.equal(sym.notes, 'vu le veto');
});

test('two sheets on one appointment: date in A survives the notes save in B (C6)', async () => {
  await db.put('pigs', { id: 'pig-00000001', name: 'Nyx', photo: null, notes: '', createdAt: '2020-01-01T00:00:00.000Z' });
  await db.put('appointments', {
    id: 'appt-0000001', pigId: 'pig-00000001', title: 'Contrôle', status: 'open',
    date: '2026-12-10', time: '14:00', place: '', notes: '', concernId: null,
    visitId: null, createdAt: '2026-12-01T00:00:00.000Z', doneAt: null,
  });
  const opening = { pigId: 'pig-00000001', title: 'Contrôle', date: '2026-12-10', time: '14:00', noDate: null, place: '', notes: '', concernId: null };
  await actions.saveAppointment(sheet('appt-0000001', opening, { ...opening, date: '2026-12-18' }));
  await actions.saveAppointment(sheet('appt-0000001', opening, { ...opening, notes: 'apporter la radio' }));
  const appt = await db.get('appointments', 'appt-0000001');
  assert.equal(appt.date, '2026-12-18', 'the date from A must survive B');
  assert.equal(appt.notes, 'apporter la radio');
});

/* A browser mints a new empty File for an untouched file input on every
   FormData: compared by identity it looked "changed", so saving the notes in
   B rewrote the photo from B's stale sheet. Reproduced on the real app: the
   patch from B carried ["photo","notes"] where only notes had moved. */
test('an untouched photo input is not rewritten by a save that changed something else (C6b)', async () => {
  const photo = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
  await db.put('pigs', {
    id: 'pig-00000002', name: 'Nyx', photo, birthdate: '2021-02-03',
    notes: 'note initiale', createdAt: '2021-02-03T00:00:00.000Z',
  });
  /* Both sheets opened with the file input empty: that is the empty File. */
  const opening = { name: 'Nyx', photo: emptyFile(), birthdate: '2021-02-03', notes: 'note initiale', birthUnknown: null };

  const patches = [];
  const original = db.patch;
  db.patch = (name, id, fields) => { patches.push({ name, keys: Object.keys(fields) }); return original(name, id, fields); };
  try {
    /* B only types a note; its photo input still holds a *new* empty File. */
    await actions.savePig(sheet('pig-00000002', opening, { ...opening, photo: emptyFile(), notes: 'note écrite dans B' }));
  } finally {
    db.patch = original;
  }
  assert.deepEqual(patches.map((p) => p.keys), [['notes']], 'only the field that moved is written');
  const pig = await db.get('pigs', 'pig-00000002');
  assert.equal(pig.notes, 'note écrite dans B');
  assert.equal(pig.name, 'Nyx');
  assert.equal(pig.birthdate, '2021-02-03', 'the birthday nobody touched is not rewritten');
  assert.ok(pig.photo instanceof Blob, 'the stored photo is left alone, not cleared');
  assert.deepEqual([...new Uint8Array(await pig.photo.arrayBuffer())], [1, 2, 3]);
});

test('a birthday picked in A survives a save in B that left it alone (C6b)', async () => {
  await db.put('pigs', {
    id: 'pig-00000003', name: 'Pip', photo: null, birthdate: null,
    notes: '', createdAt: '2022-05-05T00:00:00.000Z',
  });
  const opening = { name: 'Pip', photo: emptyFile(), birthdate: '', notes: '', birthUnknown: 'on' };
  /* A unticks "unknown" and types the real birthday. */
  await actions.savePig(sheet('pig-00000003', opening, { ...opening, birthdate: '2022-05-05', birthUnknown: null }));
  /* B, still on the old sheet, only edits the notes. */
  await actions.savePig(sheet('pig-00000003', opening, { ...opening, notes: 'arrivé en juin' }));
  const pig = await db.get('pigs', 'pig-00000003');
  assert.equal(pig.birthdate, '2022-05-05', 'the birthday from A survives B');
  assert.equal(pig.notes, 'arrivé en juin');
});
