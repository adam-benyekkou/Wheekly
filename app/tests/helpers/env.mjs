/* Wheekly — minimal DOM/storage stub for tests that must import app modules.
   No dependency: only what ui.js, theme.js and prefs.js touch at module load. */

export function installEnv() {
  if (globalThis.document && globalThis.document.__wheeklyStub) return;
  const node = () => ({
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    innerHTML: '', textContent: '', children: [],
    addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {},
    setAttribute() {}, getAttribute() { return null; }, focus() {}, select() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    contains() { return false; }, closest() { return null; },
  });
  const listeners = new Map();
  globalThis.document = {
    __wheeklyStub: true,
    body: node(),
    documentElement: { style: {}, lang: 'fr' },
    activeElement: null,
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement() { return node(); },
    createTextNode(text) { return { textContent: text }; },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener() {},
    dispatchEvent() { return true; },
    contains() { return false; },
  };
  globalThis.window = {
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener() {}, removeEventListener() {},
  };
  globalThis.CSS = globalThis.CSS || { escape: (v) => String(v).replace(/[^\w-]/g, (c) => '\\' + c) };
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  try {
    if (!globalThis.navigator) throw new Error('missing');
  } catch {
    Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
  }
}

/** Make a backup file object shaped like the File the import dialog receives. */
export function backupFile(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return { size: text.length, text: async () => text };
}
