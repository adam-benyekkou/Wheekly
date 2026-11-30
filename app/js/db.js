/* Wheekly — db.js
   IndexedDB access, schema and query helpers. All data stays on this device. */
import { uid, todayISO } from './model.js';
import { computeCareRows } from './model.js';

export const DB_NAME = 'wheekly';
export const DB_VERSION = 1;

export const STORES = {
  pigs: { keyPath: 'id', indexes: [['createdAt']] },
  weights: { keyPath: 'id', indexes: [['pigId'], ['at']] },
  tasks: { keyPath: 'id', indexes: [['scope']] },
  logs: { keyPath: 'id', indexes: [['taskId'], ['date'], ['pigId']] },
  symptoms: { keyPath: 'id', indexes: [['pigId'], ['date']] },
  photos: { keyPath: 'id', indexes: [['symptomId']] },
  visits: { keyPath: 'id', indexes: [['pigId'], ['date']] },
};

let dbPromise = null;

export function dbOpen() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      for (const [name, def] of Object.entries(STORES)) {
        if (idb.objectStoreNames.contains(name)) continue;
        const store = idb.createObjectStore(name, { keyPath: def.keyPath });
        for (const idx of def.indexes) store.createIndex(idx[0], idx[0]);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function withStore(name, mode, fn) {
  return dbOpen().then((idb) => new Promise((resolve, reject) => {
    const tx = idb.transaction(name, mode);
    const store = tx.objectStore(name);
    let result;
    try { result = fn(store); } catch (err) { reject(err); return; }
    tx.oncomplete = () => resolve(result && result.__req ? result.value : result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

function reqVal(request) {
  const box = { __req: true, value: undefined };
  request.onsuccess = () => { box.value = request.result; };
  return box;
}

export const db = {
  all: (name) => withStore(name, 'readonly', (s) => reqVal(s.getAll())),
  get: (name, id) => withStore(name, 'readonly', (s) => reqVal(s.get(id))),
  put: (name, value) => withStore(name, 'readwrite', (s) => { s.put(value); return value; }),
  putMany: (name, values) => withStore(name, 'readwrite', (s) => { values.forEach((v) => s.put(v)); return values; }),
  del: (name, id) => withStore(name, 'readwrite', (s) => { s.delete(id); }),
  clear: (name) => withStore(name, 'readwrite', (s) => { s.clear(); }),
  byIndex: (name, index, value) => withStore(name, 'readonly', (s) => reqVal(s.index(index).getAll(value))),
};

export async function seedDefaults() {
  const tasks = await db.all('tasks');
  if (tasks.length) return;
  const now = new Date().toISOString();
  await db.putMany('tasks', [
    { id: uid(), name: 'Vitamin C', everyDays: 1, scope: 'pig', icon: 'pill', isDefault: true, createdAt: now },
    { id: uid(), name: 'Nail trim', everyDays: 28, scope: 'pig', icon: 'scissors', isDefault: true, createdAt: now },
    { id: uid(), name: 'Cage clean', everyDays: 7, scope: 'household', icon: 'basket', isDefault: true, createdAt: now },
  ]);
}

/* ------------------------------------------------------------------ */
/* derived data                                                        */
/* ------------------------------------------------------------------ */
export async function getPigs() {
  const pigs = await db.all('pigs');
  return pigs.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function weightsFor(pigId) {
  const list = await db.byIndex('weights', 'pigId', pigId);
  return list.sort((a, b) => (a.at === b.at ? String(a.createdAt).localeCompare(String(b.createdAt)) : a.at.localeCompare(b.at)));
}

export async function careRows() {
  const [pigs, tasks, logs] = await Promise.all([db.all('pigs'), db.all('tasks'), db.all('logs')]);
  return computeCareRows({ tasks, pigs, logs, today: todayISO() });
}

export async function tasksForPig(pigId) {
  const rows = await careRows();
  return rows.filter((r) => r.pigId === pigId);
}
