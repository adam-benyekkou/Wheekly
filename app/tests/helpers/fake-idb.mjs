/* Wheekly — in-memory IndexedDB shim for tests. No dependency.
   Only the slice db.js uses: open/upgrade, one transaction over stores,
   put/delete/clear/get/getAll and one-column indexes. A transaction keeps a
   copy of the touched stores and restores it on abort, so rollback can be
   asserted for real. `failPutAt(n)` makes the nth put throw (quota). */

export function createFakeIDB() {
  const stores = new Map(); // name -> { keyPath, indexes: Map(name), rows: Map }
  let failAt = 0;
  let puts = 0;
  let db = null;

  const clone = (value) => (value == null ? value : structuredClone(value));
  const copyStore = (s) => new Map([...s.rows].map(([k, v]) => [k, clone(v)]));

  function makeStore(def, tx) {
    const get = (id) => {
      const req = { result: undefined, error: null };
      queueMicrotask(() => {
        req.result = def.rows.has(id) ? clone(def.rows.get(id)) : undefined;
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    };
    return {
      keyPath: def.keyPath,
      put(value) {
        puts += 1;
        if (failAt && puts === failAt) {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          tx._abort(err);
          throw err;
        }
        const row = clone(value);
        def.rows.set(row[def.keyPath], row);
        return { result: row[def.keyPath] };
      },
      delete(id) { def.rows.delete(id); },
      clear() { def.rows.clear(); },
      get,
      getAll() {
        const req = { result: undefined, error: null };
        queueMicrotask(() => {
          req.result = [...def.rows.values()].map(clone);
          if (req.onsuccess) req.onsuccess();
        });
        return req;
      },
      index(name) {
        return {
          getAll(value) {
            const req = { result: undefined, error: null };
            queueMicrotask(() => {
              req.result = [...def.rows.values()].filter((r) => r[name] === value).map(clone);
              if (req.onsuccess) req.onsuccess();
            });
            return req;
          },
        };
      },
    };
  }

  function transaction(names, mode) {
    const list = Array.isArray(names) ? names : [names];
    const backup = new Map();
    const tx = { error: null, oncomplete: null, onerror: null, onabort: null, aborted: false };
    for (const name of list) {
      const def = stores.get(name);
      if (!def) throw new Error(`NotFoundError: ${name}`);
      if (mode === 'readwrite') backup.set(name, copyStore(def));
    }
    let finished = false;
    const finish = (fn) => {
      if (finished) return;
      finished = true;
      setTimeout(() => { if (fn) fn(); }, 0);
    };
    tx._done = () => finish(tx.oncomplete);
    tx._abort = (err) => {
      if (tx.aborted) return;
      tx.aborted = true;
      tx.error = err || new Error('AbortError');
      for (const [name, rows] of backup) stores.get(name).rows = rows;
      finish(tx.onabort);
    };
    const wrapped = {};
    for (const name of list) {
      const inner = makeStore(stores.get(name), tx);
      wrapped[name] = inner;
    }
    /* Any operation schedules one completion; db.transaction calls work in a
       promise right after, so defer past that microtask. */
    queueMicrotask(() => queueMicrotask(() => { if (!tx.aborted) tx._done(); }));
    return { objectStore: (name) => wrapped[name], get error() { return tx.error; }, set oncomplete(fn) { tx.oncomplete = fn; }, set onerror(fn) { tx.onerror = fn; }, set onabort(fn) { tx.onabort = fn; }, abort: () => tx._abort() };
  }

  const fake = {
    open() {
      const req = { result: null, error: null };
      queueMicrotask(() => {
        db = {
          objectStoreNames: {
            contains: (name) => stores.has(name),
          },
          createObjectStore(name, { keyPath }) {
            stores.set(name, { keyPath, indexes: new Map(), rows: new Map() });
            return { createIndex() {} };
          },
          transaction,
          close() {},
        };
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded({ oldVersion: 0 });
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    /** Data helpers, outside the IDB surface. */
    _stores: stores,
    _seed(name, rows) {
      if (!stores.has(name)) stores.set(name, { keyPath: 'id', indexes: new Map(), rows: new Map() });
      for (const row of rows) stores.get(name).rows.set(row.id, clone(row));
    },
    _rows(name) { return [...(stores.get(name)?.rows.values() || [])].map(clone); },
    _failPutAt(n) { failAt = n; puts = 0; },
    _resetPuts() { failAt = 0; puts = 0; },
  };
  return fake;
}
