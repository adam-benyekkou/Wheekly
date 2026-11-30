/* Wheekly — a quiet, local-first care log for guinea pigs.
   Vanilla JS, IndexedDB only, no accounts, no network except the optional PDF library. */
'use strict';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const uid = () =>
  (crypto.randomUUID && crypto.randomUUID()) ||
  'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);

const pad = (n) => String(n).padStart(2, '0');
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseISO(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}
function addDays(iso, days) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + Number(days || 0));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function daysBetween(a, b) {
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}
function fmtDate(iso) {
  if (!iso) return '—';
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtShort(iso) {
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function fmtGrams(g) {
  return Math.round(g).toLocaleString('en-US');
}
function fmtMoney(n) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD',
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
  }).format(Number(n) || 0);
}
function ageLabel(birthdate) {
  if (!birthdate) return null;
  const b = parseISO(birthdate), now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return null;
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0) return `${m} mo`;
  return m ? `${y} y ${m} mo` : `${y} y`;
}
function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

let liveUrls = [];
function blobURL(blob) {
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  liveUrls.push(url);
  return url;
}
function revokeUrls() {
  liveUrls.forEach((u) => URL.revokeObjectURL(u));
  liveUrls = [];
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ */
/* database (IndexedDB)                                                */
/* ------------------------------------------------------------------ */
const DB_NAME = 'wheekly';
const DB_VERSION = 1;
const STORES = {
  pigs: { keyPath: 'id', indexes: [['createdAt']] },
  weights: { keyPath: 'id', indexes: [['pigId'], ['at']] },
  tasks: { keyPath: 'id', indexes: [['scope']] },
  logs: { keyPath: 'id', indexes: [['taskId'], ['date'], ['pigId']] },
  symptoms: { keyPath: 'id', indexes: [['pigId'], ['date']] },
  photos: { keyPath: 'id', indexes: [['symptomId']] },
  visits: { keyPath: 'id', indexes: [['pigId'], ['date']] },
};

let dbPromise = null;
function dbOpen() {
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
const db = {
  all: (name) => withStore(name, 'readonly', (s) => reqVal(s.getAll())),
  get: (name, id) => withStore(name, 'readonly', (s) => reqVal(s.get(id))),
  put: (name, value) => withStore(name, 'readwrite', (s) => { s.put(value); return value; }),
  putMany: (name, values) => withStore(name, 'readwrite', (s) => { values.forEach((v) => s.put(v)); return values; }),
  del: (name, id) => withStore(name, 'readwrite', (s) => { s.delete(id); }),
  clear: (name) => withStore(name, 'readwrite', (s) => { s.clear(); }),
  byIndex: (name, index, value) => withStore(name, 'readonly', (s) => reqVal(s.index(index).getAll(value))),
};

async function seedDefaults() {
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
async function getPigs() {
  const pigs = await db.all('pigs');
  return pigs.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
async function weightsFor(pigId) {
  const list = await db.byIndex('weights', 'pigId', pigId);
  return list.sort((a, b) => (a.at === b.at ? String(a.createdAt).localeCompare(String(b.createdAt)) : a.at.localeCompare(b.at)));
}
async function tasksForPig(pigId) {
  const [tasks, logs] = await Promise.all([db.all('tasks'), db.all('logs')]);
  return tasks.map((task) => {
    const mine = logs.filter((l) => l.taskId === task.id && (task.scope === 'household' ? l.pigId == null : l.pigId === pigId));
    mine.sort((a, b) => b.date.localeCompare(a.date));
    const last = mine[0] || null;
    const due = last ? addDays(last.date, task.everyDays) : todayISO();
    const delta = daysBetween(todayISO(), due);
    return {
      task, last, due, delta,
      state: !last ? 'new' : delta < 0 ? 'overdue' : delta === 0 ? 'today' : 'upcoming',
    };
  });
}
async function careRows() {
  const [pigs, tasks, logs] = await Promise.all([db.all('pigs'), db.all('tasks'), db.all('logs')]);
  const lastByKey = new Map();
  for (const l of logs) {
    const key = l.taskId + '|' + (l.pigId || '-');
    if (!lastByKey.has(key) || l.date > lastByKey.get(key)) lastByKey.set(key, l.date);
  }
  const rows = [];
  for (const task of tasks) {
    const targets = task.scope === 'household'
      ? [{ id: null, name: 'Household' }]
      : pigs.map((p) => ({ id: p.id, name: p.name }));
    for (const target of targets) {
      const last = lastByKey.get(task.id + '|' + (target.id || '-')) || null;
      const due = last ? addDays(last, task.everyDays) : todayISO();
      const delta = daysBetween(todayISO(), due);
      rows.push({
        task, pigId: target.id, pigName: target.name, last, due, delta,
        state: !last ? 'new' : delta < 0 ? 'overdue' : delta === 0 ? 'today' : 'upcoming',
      });
    }
  }
  const rank = { overdue: 0, today: 1, new: 2, upcoming: 3 };
  rows.sort((a, b) => (rank[a.state] - rank[b.state]) || a.delta - b.delta || a.task.name.localeCompare(b.task.name));
  return rows;
}
function weightDropAlert(points) {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  let ref = null;
  for (let i = points.length - 2; i >= 0; i--) {
    if (daysBetween(points[i].at, last.at) >= 7) { ref = points[i]; break; }
  }
  if (!ref) return null;
  const delta = last.grams - ref.grams;
  if (delta > -85) return null;
  return { delta: Math.abs(delta), from: ref, to: last, days: daysBetween(ref.at, last.at) };
}

function careLabel(row) {
  const n = Math.abs(row.delta);
  if (row.state === 'overdue') return `${plural(n, 'day', 'days')} overdue`;
  if (row.state === 'today') return 'Due today';
  if (row.state === 'new') return 'No record yet';
  if (n === 1) return 'Due tomorrow';
  return `Due in ${n} days`;
}
function carePill(row) {
  if (row.state === 'overdue') return '<span class="pill over">Overdue</span>';
  if (row.state === 'today' || row.state === 'new') return '<span class="pill due">Due today</span>';
  if (row.delta <= 3) return '<span class="pill soon">Soon</span>';
  return '<span class="pill">Later</span>';
}

/* ------------------------------------------------------------------ */
/* icons & small render helpers                                        */
/* ------------------------------------------------------------------ */
const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1L9 4h6l1.5 2h1A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z"/><circle cx="12" cy="12.5" r="3.5"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  scale: '<path d="M12 4v3"/><rect x="3.5" y="7" width="17" height="13" rx="4"/><path d="M8.4 13.1a4.2 4.2 0 0 1 7.2 0"/><circle cx="12" cy="13.6" r="1.4"/>',
  heart: '<path d="M20.4 5.9a5 5 0 0 0-7.1 0L12 7.2l-1.3-1.3a5 5 0 1 0-7.1 7.1L12 21l8.4-8a5 5 0 0 0 0-7.1Z"/>',
  alert: '<path d="M12 8v5"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/><path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  download: '<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>',
  upload: '<path d="M12 16V5"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  pill: '<rect x="2.5" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/>',
  pig: '<circle cx="8" cy="6" r="2.2"/><circle cx="16" cy="6" r="2.2"/><path d="M12 8.4c-3.1 0-5.6 2.9-5.6 6.4 0 2.9 2.1 4.9 5.6 4.9s5.6-2 5.6-4.9c0-3.5-2.5-6.4-5.6-6.4Z"/>',
  scissors: '<circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="18" r="2.6"/><path d="M8.1 16.1 18.5 4M15.9 16.1 5.5 4"/>',
  basket: '<path d="M4 10h16l-1.6 8.4a2 2 0 0 1-2 1.6H7.6a2 2 0 0 1-2-1.6Z"/><path d="M8.5 10 12 4l3.5 6"/><path d="M9.5 14v2.5M14.5 14v2.5"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 7.5h6M9 11h6M9 14.5h3"/>',
  home: '<path d="M3.5 10.4 12 3.5l8.5 6.9V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1Z"/>',
  chart: '<path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 5-6"/>',
  leaf: '<path d="M20 4s-2 9-7.5 12.5S5 20 5 20s-.5-4 2-7.5S14 6 20 4Z"/><path d="M4 20c0-5 4-9 9-11"/>',
};
function icon(name, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}

function pigAvatar(pig, size = '') {
  const cls = 'avatar' + (size ? ' ' + size : '');
  if (pig && pig.photo instanceof Blob) {
    return `<span class="${cls}"><img src="${blobURL(pig.photo)}" alt=""></span>`;
  }
  const initial = pig && pig.name ? pig.name.trim().charAt(0).toUpperCase() : '?';
  return `<span class="${cls}" aria-hidden="true">${esc(initial)}</span>`;
}
function pageHead(eyebrow, title, sub) {
  return `<div class="page-head"><div>${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ''}<h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div>`;
}

/* SVG chart: last 8 weigh-ins */
function weightChart(points) {
  if (!points.length) {
    return `<div class="empty" style="padding:18px 14px"><span class="empty-art">${icon('chart')}</span>No weigh-ins yet. The chart draws itself after the second one.</div>`;
  }
  const pts = points.slice(-8);
  const W = 320, H = 138, L = 10, R = 14, T = 16, B = 26;
  const xs = pts.map((p, i) => (pts.length === 1 ? W / 2 : L + (i * (W - L - R)) / (pts.length - 1)));
  let min = Math.min(...pts.map((p) => p.grams));
  let max = Math.max(...pts.map((p) => p.grams));
  if (max - min < 40) { min -= 20; max += 20; }
  const padY = (max - min) * 0.18;
  min -= padY; max += padY;
  const y = (g) => T + (1 - (g - min) / (max - min)) * (H - T - B);
  const xy = pts.map((p, i) => [xs[i], y(p.grams)]);

  let line = `M${xy[0][0].toFixed(1)},${xy[0][1].toFixed(1)}`;
  if (xy.length === 2) {
    line += ` L${xy[1][0].toFixed(1)},${xy[1][1].toFixed(1)}`;
  } else {
    for (let i = 0; i < xy.length - 1; i++) {
      const [x0, y0] = xy[i], [x1, y1] = xy[i + 1];
      const mx = (x0 + x1) / 2;
      line += ` C${mx.toFixed(1)},${y0.toFixed(1)} ${mx.toFixed(1)},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
  }
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${H - B} L${xy[0][0].toFixed(1)},${H - B} Z`;
  const dots = xy.map(([cx, cy], i) =>
    `<circle class="dot${i === xy.length - 1 ? ' last' : ''}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${i === xy.length - 1 ? 4.4 : 3.2}"/>`).join('');
  const first = pts[0], last = pts[pts.length - 1];
  const lastVal = `<text x="${xy[xy.length - 1][0]}" y="${(xy[xy.length - 1][1] - 9).toFixed(1)}" text-anchor="${xy.length > 4 ? 'end' : 'middle'}">${fmtGrams(last.grams)} g</text>`;
  const firstVal = (xy.length > 1 && Math.abs(xy[0][0] - xy[xy.length - 1][0]) > 70)
    ? `<text x="${xy[0][0]}" y="${(xy[0][1] - 9).toFixed(1)}" text-anchor="start">${fmtGrams(first.grams)} g</text>`
    : '';
  const dateLabels = xy.length > 1
    ? `<text x="${L}" y="${H - 8}" text-anchor="start">${esc(fmtShort(first.at))}</text>
       <text x="${W - R}" y="${H - 8}" text-anchor="end">${esc(fmtShort(last.at))}</text>`
    : `<text x="${W / 2}" y="${H - 8}" text-anchor="middle">${esc(fmtShort(last.at))}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend: ${pts.map((p) => fmtGrams(p.grams) + ' grams on ' + fmtShort(p.at)).join(', ')}">
    <defs><linearGradient id="wgrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#D98C8C" stop-opacity=".22"/><stop offset="100%" stop-color="#D98C8C" stop-opacity="0"/>
    </linearGradient></defs>
    <path class="grid" d="M${L},${H - B} H${W - R}"/>
    <path class="area" d="${area}"/>
    <path class="line" d="${line}"/>
    ${dots}${firstVal}${lastVal}
    ${dateLabels}
  </svg>`;
}

function weightSummary(points) {
  if (!points.length) return { latest: null, delta: null };
  const latest = points[points.length - 1];
  const prev = points.length > 1 ? points[points.length - 2] : null;
  return { latest, delta: prev ? latest.grams - prev.grams : null };
}
function deltaChip(delta) {
  if (delta == null) return '';
  if (delta === 0) return `<span class="delta">no change</span>`;
  const cls = delta < 0 ? 'down' : 'up';
  const arrow = delta < 0 ? '↓' : '↑';
  return `<span class="delta ${cls}">${arrow} ${fmtGrams(Math.abs(delta))} g</span>`;
}

function alertBlock(alert, pigName) {
  if (!alert) return '';
  return `<div class="alert">${icon('alert')}<div><b>Gentle heads-up — consider a check-in with your vet.</b>
    ${esc(pigName)} is ${fmtGrams(alert.delta)} g lighter than on ${esc(fmtDate(alert.from.at))} (${alert.days} days). Weight can wobble with appetite, heat or a new food — this is a log, not a diagnosis.</div></div>`;
}

/* ------------------------------------------------------------------ */
/* routing                                                             */
/* ------------------------------------------------------------------ */
const viewEl = () => $('#view');
function parseRoute() {
  const raw = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  return raw.split('/').filter(Boolean);
}
async function route() {
  closeSheet();
  revokeUrls();
  const parts = parseRoute();
  let html = '';
  let tab = 'home';
  try {
    switch (parts[0]) {
      case undefined: html = await viewHome(); tab = 'home'; break;
      case 'pigs': html = await viewPigs(); tab = 'pigs'; break;
      case 'pig':
        if (parts[2] === 'photos') { html = await viewPigPhotos(parts[1]); tab = 'pigs'; }
        else { html = await viewPig(parts[1]); tab = 'pigs'; }
        break;
      case 'weigh': html = await viewWeigh(); tab = 'weigh'; break;
      case 'care': html = await viewCare(); tab = 'care'; break;
      case 'symptom': html = await viewSymptom(parts[1]); tab = 'pigs'; break;
      case 'settings': html = await viewSettings(); tab = 'settings'; break;
      default: html = await viewHome(); tab = 'home';
    }
  } catch (err) {
    console.error(err);
    html = `<div class="empty"><span class="empty-art">${icon('alert')}</span>Something went wrong loading this page.<br><small>${esc(err.message || err)}</small></div>`;
  }
  viewEl().innerHTML = html;
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  window.scrollTo({ top: 0 });
  refreshBadge();
  if (parts[0] === 'weigh') renderWeighToday();
}
async function refreshBadge() {
  const badge = $('#care-badge');
  if (!badge) return;
  try {
    const pigs = await getPigs();
    if (!pigs.length) { badge.hidden = true; return; }
    const rows = await careRows();
    const n = rows.filter((r) => r.state !== 'upcoming').length;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.hidden = n === 0;
  } catch { badge.hidden = true; }
}

/* ------------------------------------------------------------------ */
/* views                                                               */
/* ------------------------------------------------------------------ */
async function viewHome() {
  const pigs = await getPigs();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const dateLine = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  if (!pigs.length) {
    return `${pageHead(greet, 'Wheekly', dateLine)}
    <div class="card" style="text-align:center;padding:30px 22px">
      <div class="empty-art" style="width:78px;height:78px;background:var(--rose)">${icon('pig')}</div>
      <h2 style="margin-top:10px">Start with one small pig</h2>
      <p class="muted" style="font-size:.92rem">Add a name and a photo. Everything you log after that stays on this device — no account, no cloud.</p>
      <button class="btn block" data-action="open-pig-form">${icon('plus')} Add your first pig</button>
      <p class="tiny muted" style="margin:14px 0 0">Weigh-ins, care reminders, symptom photos and vet costs — in one quiet place.</p>
    </div>`;
  }

  const rows = await careRows();
  const attention = rows.filter((r) => r.state !== 'upcoming');
  const alerts = [];
  const cards = [];
  for (const pig of pigs) {
    const pts = await weightsFor(pig.id);
    const sum = weightSummary(pts);
    const alert = weightDropAlert(pts);
    if (alert) alerts.push({ pig, alert });
    cards.push(`<a class="pig-row" href="#/pig/${pig.id}">
      ${pigAvatar(pig)}
      <span class="grow"><strong>${esc(pig.name)}</strong>
        <span class="meta">${sum.latest ? fmtGrams(sum.latest.grams) + ' g · ' + fmtShort(sum.latest.at) : 'No weigh-in yet'}</span></span>
      <span class="last">${sum.latest ? `<b>${fmtGrams(sum.latest.grams)} g</b>${deltaChip(sum.delta)}` : `<span class="pill due">weigh</span>`}</span>
    </a>`);
  }

  return `${pageHead(greet, 'Today', dateLine)}

  <div class="pig-strip">
    ${pigs.map((p) => `<a class="pig-chip" href="#/pig/${p.id}">${pigAvatar(p)}<span>${esc(p.name)}</span></a>`).join('')}
    <a class="pig-chip add-chip" href="#/pigs" data-action="open-pig-form"><span class="avatar">+</span><span>Add pig</span></a>
  </div>

  <div class="section">
    <div class="card flat" style="background:var(--cream-2);border:0">
      <div class="card-row">
        <div class="grow">
          <span class="eyebrow">Weekly ritual</span>
          <h2 style="margin:8px 0 2px">Who's on the scale?</h2>
          <p class="muted" style="margin:0;font-size:.88rem">One step each week is enough to catch a trend early.</p>
        </div>
      </div>
      <div class="btn-row"><a class="btn block" href="#/weigh">${icon('scale')} Start a weigh-in</a></div>
    </div>
  </div>

  ${alerts.map(({ pig, alert }) => alertBlock(alert, pig.name)).join('')}

  ${attention.length ? `<div class="section">
    <div class="section-head"><h2>Due today</h2><a href="#/care">All care</a></div>
    ${attention.slice(0, 3).map(careRowHTML).join('')}
    ${attention.length > 3 ? `<p class="tiny muted" style="margin:2px 2px 0">+ ${attention.length - 3} more in Care</p>` : ''}
  </div>` : ''}

  <div class="section">
    <div class="section-head"><h2>Pigs</h2><a href="#/pigs">Manage</a></div>
    <div class="pig-list">${cards.join('')}</div>
  </div>

  <p class="tiny muted center" style="margin-top:26px">Everything lives in this browser. Back it up from More → Export backup.</p>`;
}

async function viewPigs() {
  const pigs = await getPigs();
  const rows = [];
  for (const pig of pigs) {
    const pts = await weightsFor(pig.id);
    const sum = weightSummary(pts);
    const age = ageLabel(pig.birthdate);
    rows.push(`<a class="pig-row" href="#/pig/${pig.id}">
      ${pigAvatar(pig)}
      <span class="grow"><strong>${esc(pig.name)}</strong>
        <span class="meta">${age ? esc(age) + ' · ' : ''}${sum.latest ? fmtGrams(sum.latest.grams) + ' g' : 'no weight yet'}</span></span>
      <span class="last">${sum.latest ? `<b>${fmtDate(sum.latest.at)}</b><span>last weigh-in</span>` : '<span class="pill due">new</span>'}</span>
    </a>`);
  }
  return `${pageHead('Your herd', 'Pigs', plural(pigs.length, 'pig', 'pigs') + ' in your log')}
    <div class="btn-row" style="margin:0 0 16px"><button class="btn block" data-action="open-pig-form">${icon('plus')} Add a pig</button></div>
    ${pigs.length ? `<div class="pig-list">${rows.join('')}</div>` : `<div class="empty"><span class="empty-art">${icon('pig')}</span>No pigs yet. Add the first one — a name and a photo is plenty.</div>`}
    <p class="notice">A pig's profile keeps its own weight history, care tasks, symptom photos and vet visits together.</p>`;
}

async function viewPig(id) {
  const pig = await db.get('pigs', id);
  if (!pig) return missingPig();
  const [pts, tasks, symptoms, visits] = await Promise.all([
    weightsFor(id), tasksForPig(id), db.byIndex('symptoms', 'pigId', id), db.byIndex('visits', 'pigId', id),
  ]);
  const sum = weightSummary(pts);
  const alert = weightDropAlert(pts);
  const age = ageLabel(pig.birthdate);
  const due = tasks.filter((t) => t.state !== 'upcoming');
  const total = visits.reduce((acc, v) => acc + (Number(v.cost) || 0), 0);
  symptoms.sort((a, b) => b.date.localeCompare(a.date));
  visits.sort((a, b) => b.date.localeCompare(a.date));
  const symptomThumbs = [];
  for (const s of symptoms.slice(0, 3)) {
    const photos = await db.byIndex('photos', 'symptomId', s.id);
    if (photos[0]) {
      symptomThumbs.push(`<span class="thumb"><img src="${blobURL(photos[0].blob)}" alt=""><span class="thumb-date">${esc(fmtShort(photos[0].takenAt))}</span></span>`);
    }
  }

  return `<a class="link" href="#/pigs">${'← All pigs'}</a>
  <div class="hero-pig" style="margin:14px 0 18px">
    ${pigAvatar(pig, 'lg')}
    <div class="grow" style="min-width:0">
      <h1 style="margin:0">${esc(pig.name)}</h1>
      <div class="meta">${esc(age || 'age unknown')}${pig.birthdate ? ' · born ' + esc(fmtDate(pig.birthdate)) : ''}</div>
    </div>
  </div>
  ${pig.notes ? `<p class="muted" style="font-size:.9rem;margin-top:-6px">${esc(pig.notes)}</p>` : ''}

  <div class="card">
    <div class="card-row" style="align-items:flex-start">
      <div class="grow">
        <div class="w-label tiny muted" style="font-weight:900;letter-spacing:.05em;text-transform:uppercase">Latest weight</div>
        ${sum.latest ? `<div class="big-value">${fmtGrams(sum.latest.grams)}<small>g</small></div>
          <div style="margin-top:4px">${deltaChip(sum.delta)} <span class="tiny muted">${esc(fmtDate(sum.latest.at))}</span></div>`
        : `<div class="big-value" style="font-size:1.4rem;color:var(--brown-soft)">No weigh-in yet</div>`}
      </div>
      <a class="btn soft sm" href="#/weigh?pig=${pig.id}">Weigh in</a>
    </div>
    ${weightChart(pts)}
    ${alertBlock(alert, pig.name)}
  </div>

  <div class="btn-row" style="margin-top:12px">
    <button class="btn ghost sm" data-action="open-symptom-form" data-pig="${pig.id}">${icon('camera')} Symptom photo</button>
    <button class="btn ghost sm" data-action="open-visit-form" data-pig="${pig.id}">${icon('pdf')} Vet visit</button>
    <button class="btn ghost sm" data-action="export-pdf" data-pig="${pig.id}">Export PDF</button>
  </div>

  <div class="section">
    <div class="section-head"><h2>Care for ${esc(pig.name)}</h2><a href="#/care">All care</a></div>
    ${due.length ? due.map((row) => careRowHTML({ ...row, pigName: row.task.scope === 'household' ? 'Household' : pig.name, pigId: row.task.scope === 'household' ? null : pig.id })).join('') : '<p class="notice">Nothing due today. Everything is on schedule.</p>'}
  </div>

  <div class="section">
    <div class="section-head"><h2>Weight history</h2><span class="tiny muted">${plural(pts.length, 'entry', 'entries')}</span></div>
    ${pts.length ? `<div class="card"><ul class="log-list">${[...pts].reverse().slice(0, 12).map((p) => `
      <li class="log-item"><span class="when"><b>${esc(fmtDate(p.at))}</b><span>${p.at === todayISO() ? 'today' : ''}</span></span><span class="val">${fmtGrams(p.grams)} g</span></li>`).join('')}</ul></div>`
      : `<div class="empty">The first weigh-in starts the line.</div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>Symptom timeline</h2><a href="#/pig/${pig.id}/photos">Open</a></div>
    ${symptoms.length ? `<a class="timeline-entry" href="#/pig/${pig.id}/photos">
      <div class="te-head"><h3>${plural(symptoms.length, 'entry', 'entries')}</h3><span class="tiny muted">since ${esc(fmtShort(symptoms[symptoms.length - 1].date))}</span></div>
      <div class="thumb-grid">${symptomThumbs.join('')}</div>
      <p class="tiny muted" style="margin:8px 0 0">Latest: ${esc(symptoms[0].title)} · ${esc(fmtDate(symptoms[0].date))}</p>
    </a>` : `<div class="empty" style="padding:20px">No symptom photos yet.<br><span class="tiny">A dated photo is the calmest way to compare “then” with “now”.</span></div>`}
  </div>

  <div class="section">
    <div class="section-head"><h2>Vet &amp; costs</h2><button class="link" data-action="open-visit-form" data-pig="${pig.id}" style="background:none;border:0;cursor:pointer;font-family:inherit">Add visit</button></div>
    ${visits.length ? `<div class="card">
      <ul class="log-list">${visits.map((v) => `<li class="log-item" style="align-items:flex-start">
        <span class="when"><b>${esc(v.reason || 'Visit')}</b><span>${esc(fmtDate(v.date))}${v.treatment ? ' · ' + esc(v.treatment) : ''}</span>
        ${v.invoice ? `<a class="invoice-thumb" href="${blobURL(v.invoice)}" target="_blank" rel="noopener" title="Invoice photo"><img src="${blobURL(v.invoice)}" alt="Invoice"><span>invoice</span></a>` : ''}</span>
        <span class="val">${fmtMoney(v.cost)}</span></li>`).join('')}</ul>
      <div class="total-box"><span>Total vet costs</span><b>${fmtMoney(total)}</b></div>
    </div>` : `<div class="empty" style="padding:20px">No visits logged. Hopefully it stays that way.</div>`}
  </div>

  <p class="notice">Wheekly keeps a record, not a diagnosis. If something worries you, your vet is the right call.</p>`;
}

function missingPig() {
  return `<a class="link" href="#/pigs">← All pigs</a>
  <div class="empty" style="margin-top:16px"><span class="empty-art">${icon('pig')}</span>That pig isn't in this browser's log.<br><a class="link" href="#/pigs">Back to pigs</a></div>`;
}

function careRowHTML(row) {
  const isHouse = row.pigId == null;
  const meta = isHouse
    ? `Household · every ${plural(row.task.everyDays, 'day', 'days')}`
    : `${esc(row.pigName)} · every ${plural(row.task.everyDays, 'day', 'days')}`;
  return `<div class="care-row ${row.state === 'overdue' ? 'overdue' : ''}">
    <span class="care-icon" aria-hidden="true">${icon(row.task.icon || 'heart')}</span>
    <span class="grow">
      <b>${esc(row.task.name)}</b>
      <span class="meta">${meta}</span><br>
      ${carePill(row)} <span class="tiny muted" style="font-weight:700">${careLabel(row)}${row.last ? ' · last ' + esc(fmtShort(row.last.date)) : ''}</span>
    </span>
    <button class="check-btn" data-action="complete-care" data-task="${row.task.id}" data-pig="${row.pigId || ''}" aria-label="Mark ${esc(row.task.name)} done today" title="Mark done today">${icon('check')}</button>
  </div>`;
}

async function viewCare() {
  const rows = await careRows();
  const attention = rows.filter((r) => r.state !== 'upcoming');
  const soon = rows.filter((r) => r.state === 'upcoming' && r.delta <= 7);
  const later = rows.filter((r) => r.state === 'upcoming' && r.delta > 7);
  const pigs = await getPigs();

  return `${pageHead('Little routines', 'Care', 'Due and overdue, at a glance. No push notifications — just a list when you open it.')}
    <div class="btn-row" style="margin:0 0 8px"><button class="btn ghost block" data-action="open-task-form">${icon('plus')} New care task</button></div>

    <div class="care-group">
      <h2>Needs attention</h2>
      ${attention.length ? attention.map(careRowHTML).join('') : `<div class="empty" style="padding:20px"><span class="empty-art">${icon('leaf')}</span>All clear today.</div>`}
    </div>

    ${soon.length ? `<div class="care-group"><h2>Coming up</h2>${soon.map(careRowHTML).join('')}</div>` : ''}
    ${later.length ? `<div class="care-group"><h2>Later</h2>${later.map(careRowHTML).join('')}</div>` : ''}

    ${!pigs.length ? `<p class="notice">Add a pig and the per-pig defaults (vitamin C, nail trim) will appear here.</p>` : ''}
    <p class="notice">Defaults: vitamin C daily and nail trim every 4 weeks for each pig; cage clean weekly for the household. Tweak or add your own anytime.</p>`;
}

async function viewWeigh() {
  const pigs = await getPigs();
  if (!pigs.length) {
    return `${pageHead('Weigh-in', 'Who is on the scale?')}
      <div class="empty"><span class="empty-art">${icon('scale')}</span>Add a pig first, then the scale has somewhere to put the number.<br><br><button class="btn sm" data-action="open-pig-form">${icon('plus')} Add a pig</button></div>`;
  }
  const params = new URLSearchParams((location.hash.split('?')[1]) || '');
  const preselect = params.get('pig') || '';

  return `${pageHead('Weigh-in', 'Who is on the scale?', 'Put the pig on the scale first — then tap their face.')}
    <div class="weigh-card">
      <div class="grams-wrap">
        <input class="grams-input" id="grams" type="number" inputmode="numeric" min="50" max="3000" step="1" placeholder="0" aria-label="Weight in grams" autocomplete="off">
        <span class="unit">g</span>
      </div>
      <div class="choose-label">Who was it?</div>
      <div class="pig-choose">
        ${pigs.map((p) => `<button type="button" data-weigh-pig="${p.id}" class="${p.id === preselect ? 'preselected' : ''}">${pigAvatar(p)}<span>${esc(p.name)}</span></button>`).join('')}
      </div>
      <details class="details" style="margin-top:14px">
        <summary>Backdate this weigh-in</summary>
        <div class="field" style="margin:8px 0 0"><label for="weigh-date">Date</label><input id="weigh-date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
      </details>
    </div>
    <div id="weigh-feedback" style="margin-top:14px"></div>
    <p class="notice">Grams only — it's the scale's own unit, and it makes small changes visible. Tap each pig in turn if you're weighing the whole herd.</p>
    <div class="section">
      <div class="section-head"><h2>Today's entries</h2></div>
      <div class="card" id="weigh-today"><span class="tiny muted">Nothing yet today.</span></div>
    </div>`;
}

async function renderWeighToday() {
  const box = $('#weigh-today');
  if (!box) return;
  const pigs = await getPigs();
  const byId = new Map(pigs.map((p) => [p.id, p]));
  const all = await db.all('weights');
  const todays = all.filter((w) => w.at === todayISO()).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!todays.length) { box.innerHTML = '<span class="tiny muted">Nothing yet today.</span>'; return; }
  box.innerHTML = `<ul class="log-list">${todays.map((w) => {
    const p = byId.get(w.pigId);
    return `<li class="log-item">${pigAvatar(p || { name: '?' }, 'sm')}<span class="when"><b>${esc(p ? p.name : 'Unknown pig')}</b><span>${esc(new Date(w.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</span></span><span class="val">${fmtGrams(w.grams)} g</span></li>`;
  }).join('')}</ul>`;
}

async function renderWeighFeedback(pigId) {
  const box = $('#weigh-feedback');
  if (!box) return;
  const pig = await db.get('pigs', pigId);
  if (!pig) { box.innerHTML = ''; return; }
  const pts = await weightsFor(pigId);
  const alert = weightDropAlert(pts);
  const sum = weightSummary(pts);
  box.innerHTML = `<div class="card">
    <div class="card-row">
      ${pigAvatar(pig, 'sm')}
      <div class="grow"><strong>${esc(pig.name)}</strong>
        <div class="tiny muted">${sum.latest ? fmtGrams(sum.latest.grams) + ' g · ' + esc(fmtDate(sum.latest.at)) : ''}</div></div>
      ${deltaChip(sum.delta)}
    </div>
    ${weightChart(pts)}
    ${alertBlock(alert, pig.name)}
  </div>`;
}

async function viewPigPhotos(pigId) {
  const pig = await db.get('pigs', pigId);
  if (!pig) return missingPig();
  const entries = await db.byIndex('symptoms', 'pigId', pigId);
  entries.sort((a, b) => b.date.localeCompare(a.date));
  const cards = [];
  const allPhotos = [];
  for (const e of entries) {
    const photos = (await db.byIndex('photos', 'symptomId', e.id)).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    allPhotos.push(...photos);
    const first = photos[0], last = photos[photos.length - 1];
    cards.push(`<a class="timeline-entry" href="#/symptom/${e.id}">
      <div class="te-head"><h3>${esc(e.title)}</h3><span class="tiny muted">${esc(fmtDate(e.date))}</span></div>
      <div class="thumb-grid">
        ${first ? `<span class="thumb"><img src="${blobURL(first.blob)}" alt=""><span class="thumb-date">J0 · ${esc(fmtShort(first.takenAt))}</span></span>` : ''}
        ${last && last !== first ? `<span class="thumb"><img src="${blobURL(last.blob)}" alt=""><span class="thumb-date">Now · ${esc(fmtShort(last.takenAt))}</span></span>` : ''}
        ${photos.length > 2 ? `<span class="thumb" style="display:grid;place-items:center;font-weight:900;color:var(--brown-soft);background:var(--cream-2)">+${photos.length - 2}</span>` : ''}
      </div>
    </a>`);
  }
  let timelineCompare = '';
  if (allPhotos.length >= 2) {
    const sorted = [...allPhotos].sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    const first = sorted[0], last = sorted[sorted.length - 1];
    const days = daysBetween(first.takenAt, last.takenAt);
    timelineCompare = `<div class="card" style="margin-bottom:16px">
      <div class="section-head" style="margin-bottom:0"><h2>Day 0 vs latest</h2><span class="tiny muted">${days ? plural(days, 'day', 'days') + ' apart' : 'same day'}</span></div>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="First photo"></div><figcaption><b>Day 0</b>${esc(fmtDate(first.takenAt))}</figcaption></figure>
        <figure><div class="ph"><img src="${blobURL(last.blob)}" alt="Latest photo"></div><figcaption><b>Latest${days ? ' · day ' + days : ''}</b>${esc(fmtDate(last.takenAt))}</figcaption></figure>
      </div>
      <p class="tiny muted" style="margin:0">Same lighting and angle make the difference readable. Bring these to a vet visit if you're unsure.</p>
    </div>`;
  }
  return `<a class="link" href="#/pig/${pig.id}">← ${esc(pig.name)}</a>
    <div class="page-head" style="margin-top:12px"><div><span class="eyebrow">Symptom timeline</span><h1>Photos of ${esc(pig.name)}</h1><p>Same angle, same light, one photo a day — comparison gets honest.</p></div></div>
    <div class="btn-row" style="margin:0 0 16px"><button class="btn block" data-action="open-symptom-form" data-pig="${pig.id}">${icon('camera')} Add a symptom entry</button></div>
    ${timelineCompare}
    ${cards.length ? cards.join('') : `<div class="empty"><span class="empty-art">${icon('camera')}</span>No entries yet. If something looks off, one dated photo today is already useful next week.</div>`}`;
}

async function viewSymptom(id) {
  const entry = await db.get('symptoms', id);
  if (!entry) return `<a class="link" href="#/pigs">← Pigs</a><div class="empty" style="margin-top:16px">That entry is gone.</div>`;
  const pig = await db.get('pigs', entry.pigId);
  const photos = (await db.byIndex('photos', 'symptomId', id)).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  const first = photos[0], last = photos[photos.length - 1];
  const days = first && last ? daysBetween(first.takenAt, last.takenAt) : 0;
  return `<a class="link" href="#/pig/${entry.pigId}/photos">← ${esc(pig ? pig.name : 'Pig')}'s timeline</a>
    <div class="page-head" style="margin-top:12px"><div><span class="eyebrow">${esc(fmtDate(entry.date))}</span><h1>${esc(entry.title)}</h1>${pig ? `<p>${esc(pig.name)}</p>` : ''}</div></div>
    ${photos.length >= 2 ? `<div class="card">
      <h2 style="font-size:.82rem;text-transform:uppercase;letter-spacing:.06em;color:var(--brown-soft);margin:0">Day 0 vs latest</h2>
      <div class="compare">
        <figure><div class="ph"><img src="${blobURL(first.blob)}" alt="First photo"></div><figcaption><b>Day 0</b>${esc(fmtDate(first.takenAt))}</figcaption></figure>
        <figure><div class="ph"><img src="${blobURL(last.blob)}" alt="Latest photo"></div><figcaption><b>Latest${days ? ' · day ' + days : ''}</b>${esc(fmtDate(last.takenAt))}</figcaption></figure>
      </div>
      <p class="tiny muted" style="margin:0">Same lighting and angle make the difference readable. Bring these to a vet visit if you're unsure.</p>
    </div>` : ''}
    <div class="section">
      <div class="section-head"><h2>${plural(photos.length, 'photo', 'photos')}</h2><span class="tiny muted">oldest first</span></div>
      ${photos.length ? `<div class="card"><div class="thumb-grid">${photos.map((p, i) => `<span class="thumb"><img src="${blobURL(p.blob)}" alt=""><span class="thumb-date">${i === 0 ? 'J0 · ' : ''}${esc(fmtShort(p.takenAt))}</span></span>`).join('')}</div></div>` : '<div class="empty">No photos in this entry.</div>'}
    </div>
    <p class="notice">Photos and notes stay on this device. Wheekly doesn't interpret them — it just keeps the timeline tidy.</p>`;
}

async function viewSettings() {
  const [pigs, weights, symptoms, visits] = await Promise.all([db.all('pigs'), db.all('weights'), db.all('symptoms'), db.all('visits')]);
  let storage = '';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const used = (est.usage / 1048576).toFixed(1);
      const quota = est.quota >= 1073741824 ? (est.quota / 1073741824).toFixed(1) + ' GB' : Math.round(est.quota / 1048576) + ' MB';
      storage = `About ${used} MB used of ~${quota} available.`;
    }
  } catch {}
  const controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  return `${pageHead('Quiet settings', 'More', 'Backup, offline status and the small print.')}

  <div class="card">
    <div class="section-head" style="margin-bottom:6px"><h2>Your data</h2><span class="pill">${plural(pigs.length, 'pig', 'pigs')}</span></div>
    <p class="tiny muted">${plural(weights.length, 'weigh-in', 'weigh-ins')} · ${plural(symptoms.length, 'symptom entry', 'symptom entries')} · ${plural(visits.length, 'vet visit', 'vet visits')}</p>
    <div class="btn-row">
      <button class="btn" data-action="export-backup">${icon('download')} Export backup</button>
      <button class="btn ghost" data-action="pick-import">${icon('upload')} Import</button>
    </div>
    <input id="import-file" type="file" accept="application/json,.json" hidden>
    <p class="tiny muted" style="margin:12px 0 0">The backup is a single JSON file with your photos inside. Keep it in Drive, iCloud or wherever you keep important things.</p>
  </div>

  <div class="card">
    <h2 style="font-size:1.02rem">Offline</h2>
    <p class="tiny muted" style="margin:0 0 8px">${controlled ? 'Active — this app is cached and opens without a connection.' : 'Still installing. Reload once after the first visit.'}</p>
    <p class="tiny muted" style="margin:0">${storage}</p>
    <p class="notice" style="margin-top:12px">On iPhone: Share → Add to Home Screen. On Android: menu → Install app. The log keeps working in airplane mode.</p>
  </div>

  <div class="card">
    <h2 style="font-size:1.02rem">Reset</h2>
    <p class="tiny muted">Deletes every pig, weight, care log, photo and visit on this device. Export a backup first if there's any doubt.</p>
    <button class="btn danger sm" data-action="reset-data">Erase all data</button>
  </div>

  <div class="card flat" style="background:var(--cream-2);border:0">
    <h2 style="font-size:1.02rem">About Wheekly</h2>
    <p class="tiny muted" style="margin-bottom:6px">MVP · version 0.1.0</p>
    <p class="tiny muted">A calm log for guinea pig people. It records weight, care, photos and vet costs — it does not diagnose, triage or replace a vet. Google Drive sync is planned for phase 2; today your data stays in this browser.</p>
    <p class="tiny" style="margin:8px 0 0"><a class="link" href="../">← Back to wheekly.com</a></p>
  </div>

  <p class="tiny muted center" style="margin-top:20px">Made for guinea pig people. Wheek!</p>`;
}

/* ------------------------------------------------------------------ */
/* modals & forms                                                      */
/* ------------------------------------------------------------------ */
const modalRoot = () => $('#modal-root');
function openSheet(html, label = 'Dialog') {
  const root = modalRoot();
  root.innerHTML = `<div class="backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="sheet-grip"></div>${html}</div>`;
  root.classList.add('open');
  document.body.style.overflow = 'hidden';
  setTimeout(() => {
    const first = root.querySelector('input:not([type=file]):not([type=hidden]), select, textarea');
    if (first) first.focus({ preventScroll: true });
  }, 220);
}
function closeSheet() {
  const root = modalRoot();
  if (!root.classList.contains('open')) { root.innerHTML = ''; return; }
  root.classList.remove('open');
  root.innerHTML = '';
  document.body.style.overflow = '';
}
function sheetHead(title) {
  return `<div class="sheet-head"><h2>${esc(title)}</h2><button class="sheet-close" data-action="close-sheet" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
}

function pigFormHTML() {
  return `${sheetHead('Add a pig')}
  <form data-form="pig" novalidate>
    <div class="field">
      <label for="pig-name">Name</label>
      <input id="pig-name" name="name" type="text" required maxlength="40" placeholder="Mocha" autocomplete="off">
    </div>
    <div class="field">
      <label>Profile photo</label>
      <div class="photo-pick">
        <div class="photo-preview" id="pig-photo-preview">${icon('camera')}</div>
        <label class="btn ghost sm file-btn">Take or choose photo
          <input type="file" name="photo" accept="image/*" data-preview="pig-photo-preview">
        </label>
      </div>
      <div class="hint">Optional. It's cropped square on the pig's page.</div>
    </div>
    <div class="field">
      <label for="pig-birth">Birthday <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <input id="pig-birth" name="birthdate" type="date" max="${todayISO()}">
    </div>
    <div class="field">
      <label for="pig-notes">Notes <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <textarea id="pig-notes" name="notes" maxlength="600" placeholder="Loves parsley, hates the vacuum…"></textarea>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">Add pig</button></div>
  </form>`;
}

function taskFormHTML() {
  return `${sheetHead('New care task')}
  <form data-form="task" novalidate>
    <div class="field"><label for="task-name">What needs doing?</label>
      <input id="task-name" name="name" type="text" required maxlength="60" placeholder="Fresh hay refill" autocomplete="off"></div>
    <div class="field"><label for="task-every">How often?</label>
      <select id="task-every" name="everyDays">
        <option value="1">Every day</option>
        <option value="2">Every 2 days</option>
        <option value="3">Every 3 days</option>
        <option value="7">Every week</option>
        <option value="14">Every 2 weeks</option>
        <option value="28" selected>Every 4 weeks</option>
        <option value="30">Every month</option>
        <option value="90">Every 3 months</option>
      </select></div>
    <div class="field"><label>Who is it for?</label>
      <div class="radio-cards">
        <label><input type="radio" name="scope" value="pig" checked><span>Each pig<small>one reminder per pig</small></span></label>
        <label><input type="radio" name="scope" value="household"><span>The household<small>one shared reminder</small></span></label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">Create task</button></div>
  </form>`;
}

function symptomFormHTML(pigId, pigs) {
  return `${sheetHead('Symptom photo entry')}
  <form data-form="symptom" data-pig="${esc(pigId || '')}" novalidate>
    <div class="field"><label for="sym-pig">Pig</label>
      <select id="sym-pig" name="pigId" required>${pigs.map((p) => `<option value="${p.id}" ${p.id === pigId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="sym-title">What did you notice?</label>
      <input id="sym-title" name="title" type="text" required maxlength="80" placeholder="Crusty nose, small bald patch…" autocomplete="off"></div>
    <div class="field"><label for="sym-date">Date</label>
      <input id="sym-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label>Photos</label>
      <label class="btn ghost sm file-btn" style="width:100%">Take or choose photos
        <input type="file" name="photos" accept="image/*" multiple data-preview="sym-preview">
      </label>
      <div class="thumb-grid" id="sym-preview" style="margin-top:8px"></div>
      <div class="hint">Add one photo now; you can add more later as a new entry.</div>
    </div>
    <div class="btn-row"><button class="btn block" type="submit">Save entry</button></div>
  </form>`;
}

function visitFormHTML(pigId, pigs) {
  return `${sheetHead('Vet visit')}
  <form data-form="visit" data-pig="${esc(pigId || '')}" novalidate>
    <div class="field"><label for="visit-pig">Pig</label>
      <select id="visit-pig" name="pigId" required>${pigs.map((p) => `<option value="${p.id}" ${p.id === pigId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="visit-date">Date</label>
      <input id="visit-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></div>
    <div class="field"><label for="visit-reason">Reason</label>
      <input id="visit-reason" name="reason" type="text" required maxlength="80" placeholder="Check-up, nail clip, sneezing…" autocomplete="off"></div>
    <div class="field"><label for="visit-treatment">Treatment / notes <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <textarea id="visit-treatment" name="treatment" maxlength="400" placeholder="Antibiotics, dosage, follow-up…"></textarea></div>
    <div class="field"><label for="visit-cost">Cost (USD)</label>
      <input id="visit-cost" name="cost" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"></div>
    <div class="field"><label>Invoice photo <span class="muted" style="text-transform:none;letter-spacing:0">(optional)</span></label>
      <div class="photo-pick">
        <div class="photo-preview" id="invoice-preview">${icon('receipt')}</div>
        <label class="btn ghost sm file-btn">Add photo
          <input type="file" name="invoice" accept="image/*" data-preview="invoice-preview">
        </label>
      </div></div>
    <div class="btn-row"><button class="btn block" type="submit">Save visit</button></div>
  </form>`;
}

/* ------------------------------------------------------------------ */
/* image handling                                                      */
/* ------------------------------------------------------------------ */
async function compressImage(file, maxDim = 1200, quality = 0.82) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Not an image');
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    bmp = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFDFB';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not process that photo');
  return blob;
}

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */
async function openPigForm() {
  openSheet(pigFormHTML(), 'Add a pig');
}
async function savePig(form) {
  const fd = new FormData(form);
  const name = String(fd.get('name') || '').trim();
  if (!name) { toast('Give the pig a name first'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const file = form.querySelector('input[name=photo]').files[0];
    const photo = file ? await compressImage(file, 900, 0.84) : null;
    const pig = {
      id: uid(), name,
      photo, birthdate: String(fd.get('birthdate') || '') || null,
      notes: String(fd.get('notes') || '').trim(),
      createdAt: new Date().toISOString(),
    };
    await db.put('pigs', pig);
    closeSheet();
    toast(`${name} joined the herd`);
    if (parseRoute()[0] === 'weigh') await refreshWeigh();
    else await route();
  } catch (err) {
    console.error(err);
    toast('Could not save that pig');
    btn.disabled = false; btn.textContent = 'Add pig';
  }
}
async function completeCare(taskId, pigId) {
  const task = await db.get('tasks', taskId);
  if (!task) return;
  await db.put('logs', {
    id: uid(), taskId, pigId: pigId || null,
    date: todayISO(), createdAt: new Date().toISOString(),
  });
  toast(`${task.name} — done for today`);
  await route();
}

async function exportBackup() {
  const payload = { app: 'wheekly', version: 1, exportedAt: new Date().toISOString(), data: {} };
  for (const name of Object.keys(STORES)) {
    const rows = await db.all(name);
    payload.data[name] = await Promise.all(rows.map((row) => encodeRecord(row)));
  }
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `wheekly-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup downloaded');
}
async function encodeRecord(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (value instanceof Blob) {
      out[key] = { __wheeklyBlob: true, type: value.type, data: await blobToDataURL(value) };
    } else if (value && typeof value === 'object' && !(value instanceof Date)) {
      out[key] = await encodeRecord(value);
    } else out[key] = value;
  }
  return out;
}
function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function dataURLToBlob(dataUrl) {
  const [meta, b64] = String(dataUrl).split(',');
  const type = (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
async function decodeRecord(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (value && typeof value === 'object' && value.__wheeklyBlob) {
      out[key] = dataURLToBlob(value.data);
    } else if (value && typeof value === 'object') {
      out[key] = await decodeRecord(value);
    } else out[key] = value;
  }
  return out;
}
async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast('That file is not valid JSON'); return;
  }
  if (!parsed || parsed.app !== 'wheekly' || !parsed.data) { toast('Not a Wheekly backup'); return; }
  const counts = Object.entries(parsed.data).map(([k, v]) => `${v.length} ${k}`).join(', ');
  if (!confirm(`Replace everything on this device with this backup?\n\n${counts}\n\nThis cannot be undone.`)) return;
  try {
    for (const name of Object.keys(STORES)) {
      await db.clear(name);
      const rows = await Promise.all((parsed.data[name] || []).map(decodeRecord));
      if (rows.length) await db.putMany(name, rows);
    }
    toast('Backup restored');
    setTimeout(() => location.reload(), 600);
  } catch (err) {
    console.error(err);
    toast('Import failed — the backup may be damaged');
  }
}

async function resetAll() {
  if (!confirm('Erase every pig, weight, care log, photo and visit on this device?\n\nExport a backup first if you might want them back.')) return;
  for (const name of Object.keys(STORES)) await db.clear(name);
  await seedDefaults();
  toast('All data erased');
  location.hash = '#/';
  await route();
}

/* ------------------------------------------------------------------ */
/* PDF export                                                          */
/* ------------------------------------------------------------------ */
const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
let jspdfPromise = null;
function loadJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (jspdfPromise) return jspdfPromise;
  jspdfPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = JSPDF_URL;
    script.async = true;
    script.onload = () => (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF missing'));
    script.onerror = () => reject(new Error('jsPDF unavailable'));
    document.head.appendChild(script);
    setTimeout(() => reject(new Error('jsPDF timeout')), 9000);
  }).catch((err) => { jspdfPromise = null; throw err; });
  return jspdfPromise;
}

async function gatherPigHistory(pigId) {
  const [pig, pts, tasks, logs, symptoms, visits] = await Promise.all([
    db.get('pigs', pigId),
    weightsFor(pigId),
    db.all('tasks'),
    db.all('logs'),
    db.byIndex('symptoms', 'pigId', pigId),
    db.byIndex('visits', 'pigId', pigId),
  ]);
  const taskName = new Map(tasks.map((t) => [t.id, t.name]));
  const careLogs = logs
    .filter((l) => l.pigId === pigId || (l.pigId === null && tasks.find((t) => t.id === l.taskId && t.scope === 'household')))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 30)
    .map((l) => ({ date: l.date, name: taskName.get(l.taskId) || 'Care' }));
  const symptomList = [];
  for (const s of symptoms.sort((a, b) => b.date.localeCompare(a.date))) {
    const photos = await db.byIndex('photos', 'symptomId', s.id);
    symptomList.push({ ...s, photoCount: photos.length });
  }
  visits.sort((a, b) => b.date.localeCompare(a.date));
  return { pig, weights: pts, careLogs, symptoms: symptomList, visits, total: visits.reduce((n, v) => n + (Number(v.cost) || 0), 0) };
}

async function exportPigPdf(pigId) {
  const data = await gatherPigHistory(pigId);
  if (!data.pig) { toast('Pig not found'); return; }
  toast('Preparing PDF…');
  try {
    const JsPDF = await loadJsPDF();
    const doc = new JsPDF({ unit: 'mm', format: 'a4' });
    const M = 16, W = 210;
    let y = 20;
    const ensure = (h) => { if (y + h > 282) { doc.addPage(); y = 20; } };
    const heading = (text) => {
      ensure(12); y += 3;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(92, 64, 51);
      doc.text(text, M, y); y += 2;
      doc.setDrawColor(234, 220, 207); doc.setLineWidth(0.4); doc.line(M, y, W - M, y); y += 6;
    };
    const line = (text, opts = {}) => {
      doc.setFont('helvetica', opts.bold ? 'bold' : 'normal'); doc.setFontSize(opts.size || 9.5); doc.setTextColor(62, 44, 36);
      const safe = String(text).replace(/[\u2014\u2013]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
      const rows = doc.splitTextToSize(safe, W - 2 * M - (opts.indent || 0));
      ensure(rows.length * 4.6 + 2);
      doc.text(rows, M + (opts.indent || 0), y);
      y += rows.length * 4.6 + 1.4;
    };

    doc.setFillColor(243, 211, 208); doc.roundedRect(M, y - 8, W - 2 * M, 26, 5, 5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(92, 64, 51);
    doc.text(data.pig.name, M + 6, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(138, 111, 96);
    const sub = [data.pig.birthdate ? 'Born ' + fmtDate(data.pig.birthdate) : null, ageLabel(data.pig.birthdate)].filter(Boolean).join(' · ');
    doc.text(sub || 'Wheekly health record', M + 6, y + 12);
    doc.text('Exported ' + fmtDate(todayISO()), W - M - 6, y + 12, { align: 'right' });
    y += 28;

    heading('Weight history');
    if (data.weights.length) {
      line('Latest: ' + fmtGrams(data.weights[data.weights.length - 1].grams) + ' g on ' + fmtDate(data.weights[data.weights.length - 1].at), { bold: true });
      data.weights.slice(-24).forEach((w) => {
        line(fmtDate(w.at) + '   —   ' + fmtGrams(w.grams) + ' g');
      });
      if (data.weights.length > 24) line('…and ' + (data.weights.length - 24) + ' earlier entries.', { size: 8.5 });
    } else line('No weigh-ins recorded.');

    heading('Care');
    if (data.careLogs.length) data.careLogs.forEach((c) => line(fmtDate(c.date) + '   —   ' + c.name));
    else line('No care logged yet.');

    heading('Symptom timeline');
    if (data.symptoms.length) data.symptoms.forEach((s) => line(fmtDate(s.date) + '   —   ' + s.title + ' (' + plural(s.photoCount, 'photo', 'photos') + ')'));
    else line('No symptom entries.');

    heading('Vet visits & costs');
    if (data.visits.length) {
      data.visits.forEach((v) => {
        line(fmtDate(v.date) + '   —   ' + (v.reason || 'Visit') + '   —   ' + fmtMoney(v.cost), { bold: true });
        if (v.treatment) line(v.treatment, { indent: 4, size: 9 });
        if (v.invoice) line('Invoice photo attached in the app.', { indent: 4, size: 8.5 });
      });
      y += 2;
      line('Total vet costs: ' + fmtMoney(data.total), { bold: true, size: 11 });
    } else line('No vet visits recorded.');

    heading('Notes');
    line(data.pig.notes || 'No notes.');
    ensure(14);
    doc.setFontSize(8); doc.setTextColor(150, 128, 113);
    doc.text('Wheekly keeps a record, not a diagnosis. Generated locally on the owner\'s device.', M, 288);

    const slug = data.pig.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pig';
    doc.save(`wheekly-${slug}-${todayISO()}.pdf`);
    toast('PDF saved');
  } catch (err) {
    console.warn('jsPDF unavailable, falling back to print view', err);
    printableHistory(data);
    toast('PDF library offline — opened a printable page instead');
  }
}

function printableHistory(data) {
  const rows = data.weights.slice(-40).map((w) => `<tr><td>${esc(fmtDate(w.at))}</td><td>${fmtGrams(w.grams)} g</td></tr>`).join('');
  const care = data.careLogs.map((c) => `<tr><td>${esc(fmtDate(c.date))}</td><td>${esc(c.name)}</td></tr>`).join('');
  const syms = data.symptoms.map((s) => `<tr><td>${esc(fmtDate(s.date))}</td><td>${esc(s.title)}</td><td>${s.photoCount}</td></tr>`).join('');
  const visits = data.visits.map((v) => `<tr><td>${esc(fmtDate(v.date))}</td><td>${esc(v.reason || '')}</td><td>${esc(v.treatment || '')}</td><td>${fmtMoney(v.cost)}</td></tr>`).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Wheekly — ${esc(data.pig.name)}</title>
  <style>body{font-family:system-ui,sans-serif;color:#3E2C24;margin:28px;line-height:1.45}h1{font-size:22px;margin:0}h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:#8A6F60;border-bottom:1px solid #EADCCF;padding-bottom:4px;margin:22px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:4px 6px;border-bottom:1px solid #F1E6DA;vertical-align:top}.muted{color:#8A6F60;font-size:12px}.total{font-weight:700;margin-top:10px}@media print{body{margin:14mm}}</style></head>
  <body><h1>${esc(data.pig.name)}</h1><p class="muted">${data.pig.birthdate ? 'Born ' + esc(fmtDate(data.pig.birthdate)) : ''} ${esc(ageLabel(data.pig.birthdate) || '')} · Exported ${esc(fmtDate(todayISO()))}</p>
  <h2>Weight</h2>${rows ? `<table>${rows}</table>` : '<p class="muted">No weigh-ins.</p>'}
  <h2>Care</h2>${care ? `<table>${care}</table>` : '<p class="muted">No care logged.</p>'}
  <h2>Symptom timeline</h2>${syms ? `<table><tr><th>Date</th><th>Entry</th><th>Photos</th></tr>${syms}</table>` : '<p class="muted">No entries.</p>'}
  <h2>Vet visits &amp; costs</h2>${visits ? `<table><tr><th>Date</th><th>Reason</th><th>Treatment</th><th>Cost</th></tr>${visits}</table><p class="total">Total: ${fmtMoney(data.total)}</p>` : '<p class="muted">No visits.</p>'}
  <h2>Notes</h2><p>${esc(data.pig.notes || '—')}</p>
  <p class="muted" style="margin-top:26px">Wheekly keeps a record, not a diagnosis. Printed from the local copy of your data.</p>
  </body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open(); doc.write(html); doc.close();
  frame.onload = () => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { console.warn(e); }
    setTimeout(() => frame.remove(), 2000);
  };
}

/* ------------------------------------------------------------------ */
/* weigh save                                                          */
/* ------------------------------------------------------------------ */
async function saveWeight(pigId) {
  const input = $('#grams');
  const grams = Number(input.value);
  if (!input.value || !Number.isFinite(grams) || grams < 50 || grams > 3000) {
    toast('Enter a weight between 50 and 3000 g');
    input.focus();
    return;
  }
  const dateInput = $('#weigh-date');
  const at = (dateInput && dateInput.value) || todayISO();
  const pig = await db.get('pigs', pigId);
  if (!pig) return;
  await db.put('weights', {
    id: uid(), pigId, grams: Math.round(grams), at,
    createdAt: new Date().toISOString(),
  });
  input.value = '';
  input.focus();
  toast(`${fmtGrams(grams)} g saved for ${pig.name}`);
  await renderWeighFeedback(pigId);
  await renderWeighToday();
  refreshBadge();
}

async function refreshWeigh() {
  const pigs = await getPigs();
  const box = $('.pig-choose');
  if (box) {
    box.innerHTML = pigs.map((p) => `<button type="button" data-weigh-pig="${p.id}">${pigAvatar(p)}<span>${esc(p.name)}</span></button>`).join('');
  }
  await renderWeighToday();
}

/* ------------------------------------------------------------------ */
/* event wiring                                                        */
/* ------------------------------------------------------------------ */
document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'close-sheet') { closeSheet(); return; }
  if (action === 'open-pig-form') {
    e.preventDefault();
    openPigForm();
    return;
  }
  if (action === 'open-task-form') { openSheet(taskFormHTML(), 'New care task'); return; }
  if (action === 'open-symptom-form') {
    const pigs = await getPigs();
    if (!pigs.length) { toast('Add a pig first'); return; }
    openSheet(symptomFormHTML(target.dataset.pig || '', pigs), 'Symptom photo entry');
    return;
  }
  if (action === 'open-visit-form') {
    const pigs = await getPigs();
    if (!pigs.length) { toast('Add a pig first'); return; }
    openSheet(visitFormHTML(target.dataset.pig || '', pigs), 'Vet visit');
    return;
  }
  if (action === 'complete-care') {
    await completeCare(target.dataset.task, target.dataset.pig || null);
    return;
  }
  if (action === 'export-pdf') { await exportPigPdf(target.dataset.pig); return; }
  if (action === 'export-backup') { await exportBackup(); return; }
  if (action === 'pick-import') { $('#import-file').click(); return; }
  if (action === 'reset-data') { await resetAll(); return; }
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-weigh-pig]');
  if (btn) saveWeight(btn.dataset.weighPig);
});

document.addEventListener('change', async (e) => {
  const input = e.target;
  if (input.id === 'import-file' && input.files && input.files[0]) {
    await importBackup(input.files[0]);
    input.value = '';
    return;
  }
  if (input.type === 'file' && input.dataset.preview) {
    const holder = document.getElementById(input.dataset.preview);
    if (!holder) return;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    if (files.length === 1) {
      try {
        const blob = await compressImage(files[0], 900, 0.82);
        holder.innerHTML = `<img src="${blobURL(blob)}" alt="">`;
      } catch { toast('That photo could not be read'); }
    } else {
      holder.innerHTML = '';
      for (const f of files.slice(0, 4)) {
        try {
          const blob = await compressImage(f, 500, 0.7);
          const d = document.createElement('span');
          d.className = 'thumb';
          d.innerHTML = `<img src="${blobURL(blob)}" alt="">`;
          holder.appendChild(d);
        } catch {}
      }
      if (files.length > 4) holder.insertAdjacentHTML('beforeend', `<span class="tiny muted">+${files.length - 4}</span>`);
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (kind === 'pig') return savePig(form);
  if (kind === 'task') return saveTask(form);
  if (kind === 'symptom') return saveSymptom(form);
  if (kind === 'visit') return saveVisit(form);
});

async function saveTask(form) {
  const fd = new FormData(form);
  const name = String(fd.get('name') || '').trim();
  if (!name) { toast('Name the task first'); return; }
  const everyDays = Number(fd.get('everyDays')) || 7;
  const scope = fd.get('scope') === 'household' ? 'household' : 'pig';
  await db.put('tasks', {
    id: uid(), name, everyDays, scope,
    icon: scope === 'household' ? 'home' : 'heart',
    createdAt: new Date().toISOString(),
  });
  closeSheet();
  toast(`“${name}” added`);
  await route();
}

async function saveSymptom(form) {
  const fd = new FormData(form);
  const pigId = String(fd.get('pigId') || '');
  const title = String(fd.get('title') || '').trim();
  const date = String(fd.get('date') || todayISO());
  if (!pigId) { toast('Pick a pig'); return; }
  if (!title) { toast('Add a short title'); return; }
  const files = Array.from((form.querySelector('input[name=photos]') || {}).files || []);
  if (!files.length) { toast('Add at least one photo'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const entry = { id: uid(), pigId, title, date, createdAt: new Date().toISOString() };
    await db.put('symptoms', entry);
    for (const file of files.slice(0, 12)) {
      try {
        const blob = await compressImage(file, 1200, 0.82);
        await db.put('photos', { id: uid(), symptomId: entry.id, takenAt: date, blob, createdAt: new Date().toISOString() });
      } catch (err) { console.warn('photo skipped', err); }
    }
    closeSheet();
    toast('Symptom entry saved');
    location.hash = `#/symptom/${entry.id}`;
    await route();
  } catch (err) {
    console.error(err);
    toast('Could not save that entry');
    btn.disabled = false; btn.textContent = 'Save entry';
  }
}

async function saveVisit(form) {
  const fd = new FormData(form);
  const pigId = String(fd.get('pigId') || '');
  const reason = String(fd.get('reason') || '').trim();
  if (!pigId) { toast('Pick a pig'); return; }
  if (!reason) { toast('Add a reason'); return; }
  const btn = form.querySelector('[type=submit]');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const file = form.querySelector('input[name=invoice]').files[0];
    const invoice = file ? await compressImage(file, 1200, 0.8) : null;
    await db.put('visits', {
      id: uid(), pigId,
      date: String(fd.get('date') || todayISO()),
      reason,
      treatment: String(fd.get('treatment') || '').trim(),
      cost: Number(fd.get('cost') || 0) || 0,
      invoice,
      createdAt: new Date().toISOString(),
    });
    closeSheet();
    toast('Vet visit saved');
    await route();
  } catch (err) {
    console.error(err);
    toast('Could not save that visit');
    btn.disabled = false; btn.textContent = 'Save visit';
  }
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  try {
    await dbOpen();
    await seedDefaults();
  } catch (err) {
    console.error('IndexedDB unavailable', err);
    viewEl().innerHTML = `<div class="empty" style="margin-top:20px"><span class="empty-art">${icon('alert')}</span>Wheekly can't open its local database. Private browsing or a storage-blocking setting may be the cause.</div>`;
    return;
  }
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  window.addEventListener('hashchange', route);
  await route();
  renderWeighToday();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {});
    }).catch((err) => console.warn('SW registration failed', err));
  }
}
boot();
