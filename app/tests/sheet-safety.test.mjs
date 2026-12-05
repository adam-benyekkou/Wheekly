/* Wheekly — C14: sheet listeners are bound once, not per opening; and the
   small C15 bugs (foreign concern link, absurd cost, "0 mois", one blob URL
   per invoice, bilingual offline line). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';
import { formSnapshot, ageLabel } from '../js/model.js';

installEnv();
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.location = { hash: '#/pigs' };

class FakeFormData {
  constructor(form) { this.map = form.__fields || new Map(); }
  get(name) { const v = this.map.get(name); return v === undefined ? null : (Array.isArray(v) ? (v[0] ?? null) : v); }
  getAll(name) { const v = this.map.get(name); return v === undefined || v === null ? [] : (Array.isArray(v) ? v : [v]); }
  entries() { return this.map.entries(); }
  keys() { return this.map.keys(); }
}
globalThis.FormData = FakeFormData;

const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, '..');

const { db } = await import('../js/db.js');
const actions = await import('../js/actions.js');
const ui = await import('../js/ui.js');
const { t } = await import('../js/i18n/index.js');

/* A counting modal root: the real openSheet/closeSheet, no layout. */
const listeners = [];
const classes = new Set();
const root = {
  innerHTML: '',
  dataset: {},
  style: {},
  classList: {
    add: (c) => classes.add(c), remove: (c) => classes.delete(c),
    toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    contains: (c) => classes.has(c),
  },
  addEventListener(name) { listeners.push(name); },
  removeEventListener() {},
  appendChild() {},
  setAttribute() {},
  querySelector() { return null; },
  querySelectorAll() { return []; },
  contains() { return false; },
  focus() {},
};
globalThis.HTMLElement = class {};
const baseGet = globalThis.document.getElementById;
globalThis.document.getElementById = (id) => (id === 'modal-root' ? root : baseGet(id));

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-12-01T00:00:00.000Z';
const pig = (id, name) => ({ id, name, photo: null, notes: '', birthdate: null, createdAt: stamp });

/** A form-shaped stub: fields, no DOM. */
function sheet(fields) {
  return {
    dataset: {},
    __fields: new Map(Object.entries(fields)),
    querySelector(sel) {
      if (sel.includes('submit')) return null;
      if (sel.includes('invoice')) return { files: [] };
      return null;
    },
  };
}

test('opening a sheet 20 times binds its three listeners once (C14)', () => {
  for (let i = 0; i < 20; i++) ui.openSheet('<p>Bonjour</p>', 'Test');
  ui.closeSheet(true);
  assert.deepEqual(listeners, ['input', 'change', 'click']);
  const before = listeners.length;
  for (let i = 0; i < 5; i++) ui.confirmSheet({ title: 'Test', body: 'x' });
  ui.closeSheet(true);
  assert.equal(listeners.length, before);
});

test('a ten-day-old Chon reads "10 jours", never "0 mois" (C15j)', () => {
  const now = new Date(2026, 11, 5);
  const birth = new Date(2026, 10, 25);
  assert.equal(ageLabel('2026-11-25', now, 'fr'), '10 jours');
  assert.equal(ageLabel('2026-11-25', now, 'en'), '10 days');
  assert.equal(ageLabel('2026-01-25', now, 'fr'), '10 mois');
});

test('a visit or a treatment never links another Chon\'s concern (C15e)', async () => {
  for (const name of STORES) await db.clear(name);
  await db.putMany('pigs', [pig('pig-00000001', 'Morticia'), pig('pig-00000002', 'Ophélia')]);
  await db.putMany('symptoms', [
    { id: 'sym-00000001', pigId: 'pig-00000001', title: 'Œil', status: 'open', startDate: '2026-11-01', date: '2026-11-01', notes: '', resolvedAt: null, createdAt: stamp },
    { id: 'sym-00000002', pigId: 'pig-00000002', title: 'Peau', status: 'open', startDate: '2026-11-01', date: '2026-11-01', notes: '', resolvedAt: null, createdAt: stamp },
  ]);
  await actions.saveVisit(sheet({
    pigId: 'pig-00000001', reason: 'Contrôle', date: '2026-12-01', symptomId: 'sym-00000002', cost: '-12',
  }));
  let visits = await db.all('visits');
  assert.equal(visits.length, 1);
  assert.equal(visits[0].symptomId, null);
  assert.equal(visits[0].cost, 0);

  await actions.saveTreatment(sheet({
    pigId: 'pig-00000001', name: 'Vitamine C', startDate: '2026-12-01', symptomId: 'sym-00000002',
  }));
  const treatments = await db.all('treatments');
  assert.equal(treatments.length, 1);
  assert.equal(treatments[0].symptomId, null);

  /* The Chon's own concern still links. */
  await actions.saveVisit(sheet({
    pigId: 'pig-00000001', reason: 'Yeux', date: '2026-12-02', symptomId: 'sym-00000001', cost: '45',
  }));
  visits = (await db.all('visits')).sort((a, b) => a.date.localeCompare(b.date));
  assert.equal(visits[1].symptomId, 'sym-00000001');
  assert.equal(visits[1].cost, 45);
});

test('one object URL per invoice, a bilingual offline line (C15d, C15g)', () => {
  const pigSrc = readFileSync(join(appDir, 'js', 'views', 'pig.js'), 'utf8');
  assert.equal((pigSrc.match(/blobURL\(v\.invoice\)/g) || []).length, 1);
  const sw = readFileSync(join(appDir, 'sw.js'), 'utf8');
  assert.match(sw, /Wheekly is offline/);
  assert.match(sw, /hors ligne/);
  /* h: the nine-second jsPDF timeout is cleared on success. */
  const pdf = readFileSync(join(appDir, 'js', 'pdf.js'), 'utf8');
  assert.match(pdf, /clearTimeout\(timer\)/);
  /* i: no more three-condition DOM guess, the router marker decides. */
  const care = readFileSync(join(appDir, 'js', 'views', 'care.js'), 'utf8');
  assert.doesNotMatch(care, /next-title/);
  assert.match(care, /dataset\.route === 'home'/);
  /* a: the broken key with a space is gone; the real one is translated. */
  assert.notEqual(t('validate.invalid_symptom_id'), 'validate.invalid_symptom_id');
  assert.notEqual(t('validate.invalid_symptom_id', {}, 'en'), 'validate.invalid_symptom_id');
});
