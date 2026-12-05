/* Wheekly — db.js
   IndexedDB access, schema and migrations. All data stays on this device. */
import { uid, todayISO, migrateV1Snapshot, computeCareRows, migrateTaskNames, dropDoneTreatmentRows } from './model.js';
import { toast } from './ui.js';
import { t } from './i18n/index.js';

export const DB_NAME = 'wheekly';
export const DB_VERSION = 4;

/* v4 schema notes
   appointments: {id, pigId, title, status:'open'|'done'|'cancelled',
                  date:YYYY-MM-DD|null, time:'HH:MM'|null, place, notes,
                  concernId|null, visitId|null, createdAt, doneAt|null}
                 `date: null` means a date is not known yet; that row is never
                 shown as late. One appointment belongs to
                 exactly one Chon (pigId), like a vet visit. v4 only adds this
                 store; every v3 row is left untouched, and a backup written
                 before it simply has no appointments list.
*/
/* v3 schema notes
   treatments: {id, pigId, symptomId|null, name, dose, form, frequency,
                perDay|null, startDate, endDate|null, durationDays|null,
                status:'active'|'done', notes, remind, taskId|null, createdAt}
               Free text only: no dose is ever suggested. A treatment may hang
               off a health concern (symptomId) or stand alone (vitamin C).
               v3 only adds this store; every v2 row is left untouched.
*/
/* v2 schema notes
   tasks  : {id, name, icon, every:{n,unit}, scope:'household'|'pigs', pigIds:[], startDate,
             firstDue?, paused, archivedAt, isDefault, createdAt}
            firstDue is the date chosen in "Première échéance" for the very
            first occurrence; optional, so tasks and backups written before it
            keep working (they fall back to startDate). Once a log exists the
            anchor is spent and only the normal last-log + frequency rule runs.
   logs   : {id, taskId, pigId|null, date, createdAt, skipped?}
   symptoms: dossier {id, pigId, title, status:'open'|'resolved', startDate, date, resolvedAt, createdAt}
   photos : check-in {id, symptomId, takenAt, note, blob, createdAt}
*/
export const STORES = {
  pigs: { keyPath: 'id', indexes: [['createdAt']] },
  weights: { keyPath: 'id', indexes: [['pigId'], ['at']] },
  tasks: { keyPath: 'id', indexes: [['scope']] },
  logs: { keyPath: 'id', indexes: [['taskId'], ['date'], ['pigId']] },
  symptoms: { keyPath: 'id', indexes: [['pigId'], ['date']] },
  photos: { keyPath: 'id', indexes: [['symptomId']] },
  visits: { keyPath: 'id', indexes: [['pigId'], ['date']] },
  treatments: { keyPath: 'id', indexes: [['pigId'], ['symptomId']] },
  appointments: { keyPath: 'id', indexes: [['pigId'], ['date']] },
};

let dbPromise = null;
/** Forget the cached connection: the next dbOpen() starts a real new attempt. */
export function dbReset() { dbPromise = null; }

/* One BroadcastChannel per tab: after a write, other tabs re-render. A
   message is never sent back to the tab that wrote it. */
const tabBus = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wheekly') : null;
/* Node's channel keeps the test process alive; no-op in a browser. */
try { if (tabBus && tabBus.unref) tabBus.unref(); } catch { /* older engines */ }
let careCache = null;
/* Home only needs the last weigh-in and the 7–14-day alert window. Keeping a
   small derived map means its navigation never scans 3 000 weigh-ins; a
   weight write rebuilds it in the background, off the critical path. */
let recentWeights = null;
let recentWeightsLoad = null;
let recentSeq = 0;
const RECENT_WEIGHT_DAYS = 30;

function buildRecentWeights(gen) {
  return db.all('weights').then((all) => {
    const map = new Map();
    for (const row of all) {
      if (!row || !row.pigId || !row.at) continue;
      if (!map.has(row.pigId)) map.set(row.pigId, []);
      map.get(row.pigId).push(row);
    }
    for (const [pigId, list] of map) {
      list.sort((a, b) => (a.at === b.at
        ? String(a.createdAt).localeCompare(String(b.createdAt))
        : String(a.at).localeCompare(String(b.at))));
      const last = list[list.length - 1];
      const since = new Date(`${String(last.at).slice(0, 10)}T00:00:00Z`).getTime() - RECENT_WEIGHT_DAYS * 86400000;
      map.set(pigId, list.filter((p) => new Date(`${String(p.at).slice(0, 10)}T00:00:00Z`).getTime() >= since));
    }
    /* A build that started before a newer write must never win. */
    if (gen === recentSeq) recentWeights = map;
    return map;
  });
}

function startRecentBuild() {
  const gen = recentSeq;
  const task = buildRecentWeights(gen)
    .catch(() => {})
    .finally(() => { if (recentWeightsLoad === task) recentWeightsLoad = null; });
  recentWeightsLoad = task;
  return task;
}

function invalidateRecentWeights() {
  recentWeights = null;
  recentSeq += 1;
  recentWeightsLoad = null;
  startRecentBuild();
}

/** Last weigh-in + the 30-day window, per Chon. Home only. */
export async function recentWeightsByPig() {
  if (recentWeights) return recentWeights;
  const task = recentWeightsLoad || startRecentBuild();
  await task;
  return recentWeights || new Map();
}

const writeHooks = [];
/** Called after any write commits: the undo offer dies with the next write. */
export function onDbWrite(fn) { writeHooks.push(fn); }
function announce(name) {
  /* Any write invalidates the derived rows: never serve a stale badge. */
  careCache = null;
  if (name === 'weights') invalidateRecentWeights();
  for (const hook of writeHooks) { try { hook(name); } catch { /* never break a write */ } }
  try { if (tabBus) tabBus.postMessage({ type: 'write', store: name }); } catch { /* channel closed */ }
}
/** Another tab wrote: drop the memoised care rows before redrawing. */
export function invalidateCareCache() { careCache = null; }

function createSchema(idb) {
  for (const [name, def] of Object.entries(STORES)) {
    if (idb.objectStoreNames.contains(name)) continue;
    const store = idb.createObjectStore(name, { keyPath: def.keyPath });
    for (const idx of def.indexes) store.createIndex(idx[0], idx[0]);
  }
}

const reqP = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/**
 * v1 → v2: rewrite tasks (everyDays → every, scope 'pig' → 'pigs' + pigIds,
 * startDate anchor), turn symptom entries into dossiers and photos into
 * dated check-ins. Runs inside the version-change transaction.
 */
async function migrateV1(idb, tx) {
  if (!idb.objectStoreNames.contains('tasks')) return;
  const tasks = await reqP(tx.objectStore('tasks').getAll());
  const pigs = await reqP(tx.objectStore('pigs').getAll());
  const logs = await reqP(tx.objectStore('logs').getAll());
  const symptoms = idb.objectStoreNames.contains('symptoms') ? await reqP(tx.objectStore('symptoms').getAll()) : [];
  const photos = idb.objectStoreNames.contains('photos') ? await reqP(tx.objectStore('photos').getAll()) : [];

  const next = migrateV1Snapshot({ pigs, tasks, logs, symptoms, photos });

  const tStore = tx.objectStore('tasks');
  for (const t of next.tasks) tStore.put(t);
  if (idb.objectStoreNames.contains('symptoms')) {
    const sStore = tx.objectStore('symptoms');
    for (const s of next.symptoms) sStore.put(s);
  }
  if (idb.objectStoreNames.contains('photos')) {
    const pStore = tx.objectStore('photos');
    for (const c of next.photos) pStore.put(c);
  }
}

/**
 * Everything a version change must do. Exported so a failed migration can be
 * tested: any throw aborts the upgrade transaction, and the database stays at
 * its previous version with every row intact.
 */
export async function applyUpgrade(idb, tx, oldVersion, migrate = migrateV1) {
  if (typeof idb.createObjectStore === 'function') createSchema(idb);
  if (oldVersion >= 1 && oldVersion < 2) {
    try {
      await migrate(idb, tx);
    } catch (err) {
      try { tx.abort(); } catch { /* already aborted */ }
      throw err;
    }
  }
}

export function dbOpen() {
  if (dbPromise) return dbPromise;
  let promise;
  promise = new Promise((resolve, reject) => {
    let settled = false;
    let abandoned = false;
    let req;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      /* Never keep a rejected promise: Retry must genuinely reopen, even in
         the same session, even if the other tab was closed since. */
      if (dbPromise === promise) dbPromise = null;
      reject(err);
    };
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      queueMicrotask(() => fail(err));
      return;
    }
    req.onupgradeneeded = (event) => {
      const oldVersion = event.oldVersion || 0;
      /* A failed migration aborts the transaction: the old version and all of
         its data survive, and the open request fails below. */
      applyUpgrade(req.result, req.transaction, oldVersion).catch((err) => {
        console.error('Wheekly: migration failed', err);
        try { req.transaction.abort(); } catch { /* already aborted */ }
      });
    };
    req.onsuccess = () => {
      if (abandoned) { try { req.result.close(); } catch { /* gone */ } return; }
      if (settled) return;
      settled = true;
      const idb = req.result;
      idb.onversionchange = () => {
        idb.close();
        dbPromise = null;
        /* Persistent: the tab is now stale, a 2.6 s toast would be missed. */
        toast(t('toast.db_updated_other_tab'), {
          action: t('app.reload'),
          onAction: () => location.reload(),
          timeout: 0,
        });
      };
      idb.onclose = () => { dbPromise = null; };
      resolve(idb);
    };
    /* A rejected promise must never be cached for the life of the tab: after
       a transient failure (another tab blocking the upgrade), Retry works. */
    req.onerror = () => fail(req.error || new Error('IndexedDB open failed'));
    req.onblocked = () => {
      /* Another tab holds the previous version open. Release the screen now;
         the next attempt succeeds once that tab is gone. The abandoned
         connection is closed if it ever opens. */
      abandoned = true;
      toast(t('toast.close_other_tabs'), { timeout: 6000 });
      fail(Object.assign(new Error('IndexedDB upgrade blocked'), { name: 'BlockedError' }));
    };
  });
  dbPromise = promise;
  return promise;
}

/** Run `fn(store)` inside one transaction; optional multi-store support. */
export function withStore(name, mode, fn) {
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
  put: (name, value) => withStore(name, 'readwrite', (s) => { s.put(value); announce(name); return value; }),
  putMany: (name, values) => withStore(name, 'readwrite', (s) => { values.forEach((v) => s.put(v)); announce(name); return values; }),
  del: (name, id) => withStore(name, 'readwrite', (s) => { s.delete(id); announce(name); }),
  clear: (name) => withStore(name, 'readwrite', (s) => { s.clear(); announce(name); }),
  byIndex: (name, index, value) => withStore(name, 'readonly', (s) => reqVal(s.index(index).getAll(value))),

  /**
   * Merge `fields` into the stored record *inside* the readwrite transaction,
   * so two tabs editing different fields of the same Chon (or concern,
   * treatment, appointment) both keep their change. Writing a whole record
   * built from a stale snapshot is what lost the other tab's notes.
   */
  patch: (name, id, fields) => withStore(name, 'readwrite', (s) => {
    const box = { __req: true, value: undefined };
    const request = s.get(id);
    request.onsuccess = () => {
      const current = request.result;
      if (!current) { box.value = null; return; }
      box.value = { ...current, ...fields };
      s.put(box.value);
    };
    announce(name);
    return box;
  }),

  /**
   * One transaction across several stores. `work` receives {storeName: store}.
   * The whole transaction is committed only if `work` resolves; any throw
   * aborts it, so a failed import leaves the previous data untouched.
   */
  transaction: (names, mode, work) => dbOpen().then((idb) => new Promise((resolve, reject) => {
    let tx;
    try { tx = idb.transaction(names, mode); } catch (err) { reject(err); return; }
    const stores = {};
    for (const name of names) stores[name] = tx.objectStore(name);
    tx.oncomplete = () => {
      if (mode === 'readwrite') names.forEach(announce);
      resolve(true);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    Promise.resolve()
      .then(() => work(stores, tx))
      .catch((err) => {
        try { tx.abort(); } catch {}
        reject(err);
      });
  })),
};

/** The three default care tasks, as fresh rows. Pure enough to be tested. */
export function defaultTasks(now = new Date().toISOString(), startDate = todayISO()) {
  const base = { scope: 'pigs', pigIds: [], startDate, paused: false, archivedAt: null, isDefault: true, createdAt: now };
  return [
    { id: uid(), name: 'Vitamin C', nameKey: 'vitamin_c', every: { n: 1, unit: 'day' }, icon: 'pill', ...base },
    { id: uid(), name: 'Nail trim', nameKey: 'nail_trim', every: { n: 4, unit: 'week' }, icon: 'scissors', ...base },
    { id: uid(), name: 'Cage clean', nameKey: 'cage_clean', every: { n: 1, unit: 'week' }, icon: 'basket', ...base, scope: 'household' },
  ];
}

export async function seedDefaults() {
  const tasks = await db.all('tasks');
  if (tasks.length) { await ensureTaskNameKeys(tasks); return; }
  await db.putMany('tasks', defaultTasks());
}

/** Add the stable key to default tasks saved before i18n; never renames. */
async function ensureTaskNameKeys(tasks) {
  const next = migrateTaskNames(tasks);
  if (next !== tasks) await db.putMany('tasks', next.filter((t, i) => t !== tasks[i]));
}

/* ------------------------------------------------------------------ */
/* derived data                                                        */
/* ------------------------------------------------------------------ */
export async function getPigs() {
  const pigs = await db.all('pigs');
  return pigs.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/**
 * Every Chon's weigh-ins in one read, sorted oldest → newest per Chon.
 * One `getAll` instead of one index query per Chon: at 50 Chons the Home
 * screen used to run 50 serial IndexedDB requests.
 */
export async function weightsByPig() {
  const all = await db.all('weights');
  const map = new Map();
  for (const w of all) {
    if (!w || !w.pigId) continue;
    if (!map.has(w.pigId)) map.set(w.pigId, []);
    map.get(w.pigId).push(w);
  }
  for (const list of map.values()) {
    list.sort((a, b) => (a.at === b.at ? String(a.createdAt).localeCompare(String(b.createdAt)) : String(a.at).localeCompare(String(b.at))));
  }
  return map;
}

export async function weightsFor(pigId) {
  const list = await db.byIndex('weights', 'pigId', pigId);
  return list.sort((a, b) => (a.at === b.at ? String(a.createdAt).localeCompare(String(b.createdAt)) : a.at.localeCompare(b.at)));
}

export async function careRows(includeArchived = false) {
  /* One navigation asks for the same rows from the badge, the tabs and the
     view. A 250 ms memo (invalidated by every write) turns ~15 full scans per
     screen into 5. Reads are pure, so sharing them is safe. */
  if (careCache && careCache.include === includeArchived && Date.now() - careCache.at < 250) {
    return careCache.rows;
  }
  const [pigs, tasks, logs, treatments, symptoms] = await Promise.all([
    db.all('pigs'), db.all('tasks'), db.all('logs'), db.all('treatments'), db.all('symptoms'),
  ]);
  const rows = computeCareRows({ tasks, pigs, logs, today: todayISO(), includeArchived });
  /* A task may point at one health concern: the title rides on the task copy
     so every care line can say "Pour : …" without another lookup. */
  const titleById = new Map(symptoms.map((s) => [s.id, s.title]));
  for (const row of rows) {
    if (row.task && row.task.concernId && row.task.concernTitle === undefined) {
      row.task.concernTitle = titleById.get(row.task.concernId) || null;
    }
  }
  /* A reminder created for a treatment disappears with it: the linked task
     is filtered at read time, so no other care row is touched. */
  const out = dropDoneTreatmentRows(rows, treatments, todayISO());
  careCache = { at: Date.now(), include: includeArchived, rows: out };
  return out;
}

/** Recompute a single row after a check-in, for an in-place DOM update. */
export async function careRowFor(taskId, pigId = null) {
  const rows = await careRows(true);
  return rows.find((r) => r.task.id === taskId && (r.pigId || null) === (pigId || null)) || null;
}

export async function tasksForPig(pigId) {
  const rows = await careRows();
  return rows.filter((r) => r.pigId === pigId);
}
