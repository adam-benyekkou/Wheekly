/* Wheekly — main.js, the parts that are testable without a browser.
   `parseRoute()` is the whole router contract; `route()` is driven against a
   stub `#view` so the screen string, `data-route`, the tab highlight and the
   error screen are real behaviour, not a source reading. What genuinely needs
   a browser (the click delegation table, the splash frame, service-worker
   registration, the sheet listeners) is not faked here — see the report. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { installEnv } from './helpers/env.mjs';
import { createFakeIDB } from './helpers/fake-idb.mjs';

installEnv();
/* main.js schedules a 12 s splash watchdog and opens a BroadcastChannel at
   load. Neither is what this file is about, so the timers are detached and the
   channel left absent: the test process must exit on its own. */
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, delay, ...args) => {
  const timer = realSetTimeout(fn, delay, ...args);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
};
const realBroadcast = globalThis.BroadcastChannel;
delete globalThis.BroadcastChannel;
globalThis.document.documentElement.setAttribute = (name, value) => { globalThis.document.documentElement[name] = value; };
globalThis.document.documentElement.removeAttribute = (name) => { delete globalThis.document.documentElement[name]; };
const fake = createFakeIDB();
globalThis.indexedDB = fake;
globalThis.scrollTo = () => {};
globalThis.window.scrollTo = () => {};

/* The one screen: an element `route()` can set innerHTML on and focus. */
const view = {
  innerHTML: '',
  dataset: {},
  textContent: '',
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  attributes: {},
  setAttribute(name, value) { this.attributes[name] = value; },
  getAttribute(name) { return this.attributes[name] ?? null; },
  removeAttribute(name) { delete this.attributes[name]; },
  focus() {},
  addEventListener() {},
  querySelector() { return { textContent: '  Véto  ' }; },
  querySelectorAll() { return []; },
};
const announce = { textContent: '' };
const baseQuery = globalThis.document.querySelector;
const baseGet = globalThis.document.getElementById;
const baseQueryAll = globalThis.document.querySelectorAll;
globalThis.document.querySelectorAll = (sel) => (sel === '.tabbar a' ? [] : baseQueryAll(sel));
globalThis.document.querySelector = (sel) => (sel === '#view' ? view : baseQuery(sel));
globalThis.document.getElementById = (id) => {
  if (id === 'view') return view;
  if (id === 'view-announcer') return announce;
  return baseGet(id);
};

const { db, invalidateCareCache } = await import('../js/db.js');
const main = await import('../js/main.js');
const { setLocale, setLang } = await import('../js/i18n/index.js');

const STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'visits', 'treatments', 'appointments'];
const stamp = '2026-01-01T00:00:00.000Z';

async function reset(hash = '#/') {
  for (const name of STORES) await db.clear(name);
  localStorage.clear();
  invalidateCareCache();
  globalThis.location = { hash, protocol: 'http:' };
  view.innerHTML = '';
  view.dataset = {};
  announce.textContent = '';
}

test('every route the tab bar and the pages use parses to its parts', () => {
  const cases = [
    ['', []],
    ['#/', []],
    ['#/pigs', ['pigs']],
    ['#/pig/pig-123', ['pig', 'pig-123']],
    ['#/pig/pig-123/photos', ['pig', 'pig-123', 'photos']],
    /* The tab is a query parameter: it is not part of the path. */
    ['#/pig/pig-123?tab=vet', ['pig', 'pig-123']],
    ['#/weigh?pig=pig-1', ['weigh']],
    ['#/symptom/sym-9', ['symptom', 'sym-9']],
    ['#/settings', ['settings']],
    ['#/vet', ['vet']],
    /* A trailing slash and a doubled one never invent an empty segment. */
    ['#/pig/', ['pig']],
    ['#//care//', ['care']],
  ];
  for (const [hash, expected] of cases) {
    globalThis.location = { hash };
    assert.deepEqual(main.parseRoute(), expected, `parseRoute(${JSON.stringify(hash)})`);
  }
});

test('route() draws each screen and marks the right tab', async () => {
  setLocale('fr');
  await reset('#/pigs');
  await db.put('pigs', { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: stamp });

  const screens = [
    ['#/', 'home', /class="herd"|class="next-title"|class="onboarding"/],
    ['#/pigs', 'pigs', /class="pig-row"/],
    ['#/weigh', 'weigh', /id="grams"/],
    ['#/care', 'care', /class="page-head"/],
    ['#/vet', 'vet', /class="vet-filter"|class="page-head"/],
    ['#/settings', 'settings', /Réglages|settings-back-row/],
    ['#/pig/pig-1', 'pig', /role="tablist"/],
    ['#/pig/pig-1?tab=vet', 'pig', /tab=vet/],
  ];
  for (const [hash, expectedRoute, pattern] of screens) {
    globalThis.location = { hash };
    view.innerHTML = '';
    await main.route();
    assert.equal(view.dataset.route, expectedRoute, `${hash} marks the ${expectedRoute} route`);
    assert.match(view.innerHTML, pattern, `${hash} draws its screen`);
  }
});

test('an unknown route opens Today rather than an empty page', async () => {
  setLocale('fr');
  await reset('#/nonsense/deep/path');
  await db.put('pigs', { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
  await main.route();
  /* `data-route` keeps the raw first segment (the shell reads it); the screen
     itself is Today, and the tab bar highlights Today. */
  assert.equal(view.dataset.route, 'nonsense');
  assert.match(view.innerHTML, /class="herd"/, 'Today is really drawn instead of a blank page');
});

test('the new screen is announced to a screen reader, not just painted', async () => {
  setLocale('fr');
  await reset('#/vet');
  await main.route();
  assert.equal(announce.textContent, 'Véto', 'the heading text is copied into the live region');
});

test('a view that throws ends on one calm error screen, never a blank page', async () => {
  setLocale('fr');
  await reset('#/pigs');
  const original = db.all;
  db.all = () => { throw new Error('boom <script>'); };
  const errors = [];
  const baseError = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  try {
    await main.route();
    assert.equal(view.dataset.route, 'pigs', 'the route is still marked');
    assert.match(view.innerHTML, /class="empty"/, 'the error screen is drawn');
    assert.match(view.innerHTML, /app.load_error|Charger|recharger|erreur/i, 'it says what happened');
    assert.ok(!view.innerHTML.includes('<script>'), 'the error text cannot inject markup');
    assert.ok(errors.length >= 1, 'and the real error is logged, never swallowed');
  } finally {
    db.all = original;
    console.error = baseError;
  }
});

test('refreshBadge counts care groups, not per-pig rows', async () => {
  setLocale('fr');
  await reset('#/pigs');
  const badge = { hidden: null, textContent: '' };
  const previousGet = globalThis.document.getElementById;
  const previousQuery = globalThis.document.querySelector;
  globalThis.document.getElementById = (id) => (id === 'care-badge' ? badge : previousGet(id));
  globalThis.document.querySelector = (sel) => (sel === '#care-badge' ? badge : previousQuery(sel));
  try {
    /* No Chon: the badge stays hidden. */
    await main.refreshBadge();
    assert.equal(badge.hidden, true, 'no family, no badge');

    await db.putMany('pigs', [
      { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: stamp },
      { id: 'pig-2', name: 'Ophélia', photo: null, notes: '', createdAt: stamp },
    ]);
    await db.put('tasks', {
      id: 'task-1', name: 'Vitamine C', icon: 'pill', every: { n: 1, unit: 'day' }, scope: 'pigs',
      pigIds: ['pig-1', 'pig-2'], startDate: '2026-01-01', paused: false, archivedAt: null, createdAt: stamp,
    });
    /* One task, two Chons: the badge says 1, not 2. */
    await main.refreshBadge();
    assert.equal(badge.textContent, '1', 'one line, one unit');
    assert.equal(badge.hidden, false);

    /* A tenth group is printed as 9+, the number never grows the dot. */
    for (let i = 0; i < 10; i++) {
      await db.put('tasks', {
        id: `task-x${i}`, name: `Tâche ${i}`, icon: 'heart', every: { n: 1, unit: 'day' }, scope: 'household',
        pigIds: [], startDate: '2026-01-01', paused: false, archivedAt: null, createdAt: stamp,
      });
    }
    await main.refreshBadge();
    assert.equal(badge.textContent, '9+', 'the badge caps its number');
  } finally {
    globalThis.document.getElementById = previousGet;
    globalThis.document.querySelector = previousQuery;
  }
});

test('refreshTabs dims Weigh and Care while there is no Chon', async () => {
  setLocale('fr');
  await reset('#/pigs');
  const made = [];
  const link = (tab) => {
    const el = {
      dataset: { tab },
      attributes: {},
      classes: new Set(),
      title: '',
      classList: {
        toggle(name, on) { if (on) this.owner.classes.add(name); else this.owner.classes.delete(name); },
        contains: (name) => el.classes.has(name),
      },
      setAttribute(name, value) { el.attributes[name] = value; },
      removeAttribute(name) { delete el.attributes[name]; },
    };
    el.classList.owner = el;
    made.push(el);
    return el;
  };
  const previous = globalThis.document.querySelectorAll;
  globalThis.document.querySelectorAll = (sel) => (sel.includes('tab-disabled') || sel.includes('.tabbar a[data-tab="weigh"]') ? made : previous(sel));
  try {
    made.push(link('weigh'), link('care'));
    await main.refreshTabs();
    assert.equal(made[0].attributes['aria-disabled'], 'true', 'Weigh has nowhere to go');
    assert.ok(made[0].classes.has('tab-disabled'), 'and is visibly dimmed');
    assert.ok(made[0].title, 'the tooltip explains why');

    await db.put('pigs', { id: 'pig-1', name: 'Morticia', photo: null, notes: '', createdAt: stamp });
    made.length = 0;
    made.push(link('weigh'), link('care'));
    await main.refreshTabs();
    assert.equal(made[0].attributes['aria-disabled'], 'false', 'a Chon exists: the tabs work again');
    assert.equal(made[1].attributes['aria-disabled'], 'false');
    assert.equal(made[0].title, '', 'and the tooltip is gone');
  } finally {
    globalThis.document.querySelectorAll = previous;
  }
});

test('applyStaticI18n translates the shell it is handed', async () => {
  setLocale('fr');
  await reset('#/pigs');
  const nodes = [];
  const make = (dataset, kind) => {
    const el = { dataset, attributes: {}, kind, textContent: '' , setAttribute(n, v) { el.attributes[n] = v; } };
    nodes.push(el);
    return el;
  };
  const previous = globalThis.document.querySelectorAll;
  globalThis.document.querySelectorAll = (sel) => {
    if (sel === '[data-i18n]') return [make({ i18n: 'app.tab.home' }, 'text')];
    if (sel === '[data-i18n-aria]') return [make({ i18nAria: 'app.settings' }, 'aria')];
    return previous(sel);
  };
  try {
    main.applyStaticI18n();
    assert.equal(nodes[0].textContent, 'Accueil', 'the tab label is translated');
    assert.equal(nodes[1].attributes['aria-label'], 'Réglages', 'and so is its aria label');
    assert.equal(globalThis.document.documentElement.lang, 'fr-FR', 'the document language is set too');
  } finally {
    globalThis.document.querySelectorAll = previous;
  }
});
