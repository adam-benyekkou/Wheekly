/* Wheekly — model.js
   Pure functions only: no DOM, no IndexedDB, no globals.
   Everything here can (and is) tested with `node --test tests/model.test.mjs`. */

/** Unique id (crypto.randomUUID with a fallback). */
export const uid = () =>
  (crypto.randomUUID && crypto.randomUUID()) ||
  'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);

/* ------------------------------------------------------------------ */
/* dates                                                               */
/* ------------------------------------------------------------------ */
const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO(now = new Date()) {
  return isoDate(now);
}

/** Parse YYYY-MM-DD into a local Date at noon (safe against DST edges). */
export function parseISO(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function addDays(iso, days) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + Number(days || 0));
  return isoDate(d);
}

/** Add calendar months, clamping to the last day of the target month. */
export function addMonths(iso, months) {
  const d = parseISO(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + Number(months || 0));
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return isoDate(d);
}

/** Whole days between two YYYY-MM-DD dates, computed in UTC (DST-proof). */
export function daysBetween(a, b) {
  const utc = (iso) => {
    const [y, m, d] = String(iso || '').split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  return Math.round((utc(b) - utc(a)) / 86400000);
}

export function maxDate(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a >= b ? a : b;
}

/** Add one frequency step ({n, unit}) to a YYYY-MM-DD anchor. */
export function addFrequency(iso, every) {
  const n = Math.max(1, Number(every && every.n) || 1);
  const unit = (every && every.unit) || 'day';
  if (unit === 'week') return addDays(iso, n * 7);
  if (unit === 'month') return addMonths(iso, n);
  return addDays(iso, n);
}

/* ------------------------------------------------------------------ */
/* formatting                                                          */
/* ------------------------------------------------------------------ */
export function fmtDate(iso) {
  if (!iso) return '—';
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtShort(iso) {
  if (!iso) return '—';
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function fmtGrams(g) {
  return Math.round(g).toLocaleString('en-US');
}

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD'];

/** EUR for French browsers, USD otherwise. Pure; used when nothing is saved. */
export function defaultCurrency(locale = '') {
  return /^fr\b/i.test(String(locale)) ? 'EUR' : 'USD';
}

export function fmtMoney(n, currency = 'USD') {
  const code = CURRENCIES.includes(currency) ? currency : 'USD';
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: code,
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
  }).format(Number(n) || 0);
}

export function ageLabel(birthdate, now = new Date()) {
  if (!birthdate) return null;
  const b = parseISO(birthdate);
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return null;
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0) return `${m} mo`;
  return m ? `${y} y ${m} mo` : `${y} y`;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "every 4 weeks", "every day", "every 2 months" */
export function everyLabel(every) {
  const n = Math.max(1, Number(every && every.n) || 1);
  const unit = (every && every.unit) || 'day';
  if (n === 1) return unit === 'day' ? 'every day' : unit === 'week' ? 'every week' : 'every month';
  return `every ${n} ${unit}s`;
}

/* ------------------------------------------------------------------ */
/* care schedule                                                       */
/* ------------------------------------------------------------------ */

/** Pigs a task applies to. Household tasks return [null]. */
export function taskTargets(task, pigs) {
  if (task.scope === 'household') return [{ id: null, name: 'Household', createdAt: null }];
  const ids = Array.isArray(task.pigIds) ? task.pigIds : [];
  const list = ids.length ? pigs.filter((p) => ids.includes(p.id)) : pigs;
  return list.map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt || null }));
}

/**
 * Anchor date for a (task, pig) pair with no log yet: the later of the task's
 * start date and the pig's creation date, so a pig added later never inherits
 * a bogus "overdue by 200 days".
 */
export function careAnchor(task, target, today) {
  const taskStart = task.startDate || today;
  if (!target || !target.createdAt) return taskStart;
  const created = String(target.createdAt).slice(0, 10);
  return maxDate(taskStart, created);
}

export function dueState(delta) {
  if (delta < 0) return 'overdue';
  if (delta === 0) return 'today';
  return 'upcoming';
}

/** Every-step of a task, tolerating the v1 `everyDays` shape. */
export function taskEvery(task) {
  if (task && task.every && task.every.n) return task.every;
  return { n: Math.max(1, Number(task && task.everyDays) || 1), unit: 'day' };
}

/**
 * The single source of truth for "what is due" — used by care rows, the pig
 * page and the tab badge. No IndexedDB, no DOM.
 *
 * Due date = last log for that (task, pig) + frequency. Without a log the
 * anchor is max(task.startDate, pig creation date): a task created or a pig
 * added later never invents a "due today" pile-up, and a new pig never
 * inherits weeks of overdue reminders. Archived tasks are skipped; paused
 * tasks are returned with state 'paused' so views can park them.
 */
export function computeCareRows({ tasks, pigs, logs, today = todayISO(), includeArchived = false }) {
  const lastByKey = new Map();
  for (const l of logs || []) {
    const key = l.taskId + '|' + (l.pigId || '-');
    const prev = lastByKey.get(key);
    if (!prev || String(l.date) > String(prev.date)) lastByKey.set(key, l);
  }
  const rows = [];
  for (const task of tasks || []) {
    if (task.archivedAt && !includeArchived) continue;
    for (const target of taskTargets(task, pigs || [])) {
      const last = lastByKey.get(task.id + '|' + (target.id || '-')) || null;
      const anchor = (last && last.date) || careAnchor(task, target, today);
      const due = addFrequency(anchor, taskEvery(task));
      const delta = daysBetween(today, due);
      rows.push({
        task, pigId: target.id, pigName: target.name,
        last, due, delta,
        state: task.paused ? 'paused' : dueState(delta),
        hasLog: !!last,
      });
    }
  }
  const rank = { overdue: 0, today: 1, upcoming: 2, paused: 3 };
  rows.sort((a, b) => (rank[a.state] - rank[b.state]) || a.delta - b.delta || String(a.task.name).localeCompare(String(b.task.name)));
  return rows;
}

/** Human label for a care row ("3 days overdue", "Due today", …). */
export function careLabel(row) {
  if (row.state === 'paused') return 'Paused';
  const n = Math.abs(row.delta);
  if (row.state === 'overdue') return `${plural(n, 'day', 'days')} late`;
  if (row.state === 'today') return 'Due today';
  if (n === 1) return 'Due tomorrow';
  return `Due in ${n} days`;
}

/**
 * One definition of "to do now": care rows that are overdue or due today,
 * on a live (not archived) and not paused task. Weigh-ins are deliberately
 * excluded — they have their own label on the home screen and never inflate
 * the Care badge. Shared by the tab badge, the home counter and the Care list.
 */
export function todoCount(rows = []) {
  return (rows || []).filter((r) => r && r.task && !r.task.archivedAt
    && r.state !== 'paused' && (r.state === 'overdue' || r.state === 'today')).length;
}

/* ------------------------------------------------------------------ */
/* care grouping (one line for a task shared by several pigs)          */
/* ------------------------------------------------------------------ */

const STATE_RANK = { overdue: 0, today: 1, upcoming: 2, paused: 3 };

/** Most pressing state of a set of rows; `delta` is the most negative one. */
export function aggregateCareState(rows = []) {
  if (!rows.length) return { state: 'upcoming', delta: 0 };
  const order = rows.slice().sort((a, b) => (STATE_RANK[a.state] - STATE_RANK[b.state]) || a.delta - b.delta);
  const first = order[0];
  return { state: first.state, delta: first.delta };
}

/**
 * Fold the per-pig rows of one task into a single line when that task follows
 * several pigs. Household tasks, single-pig tasks, paused tasks and archived
 * tasks stay individual lines, so pausing one hidden pig never hides the rest.
 *
 * Each group keeps the row order of computeCareRows, the aggregate state of
 * its most pressing pig, and the rows still due (used by "Done for all").
 */
export function groupCareRows(rows = []) {
  const groups = [];
  const byTask = new Map();
  for (const row of rows || []) {
    if (!row || !row.task) continue;
    const groupable = row.task.scope === 'pigs' && row.pigId != null
      && row.state !== 'paused' && !row.task.archivedAt;
    if (!groupable) {
      groups.push({ task: row.task, rows: [row], state: row.state, delta: row.delta, shared: false });
      continue;
    }
    let group = byTask.get(row.task.id);
    if (!group) {
      group = { task: row.task, rows: [], shared: false };
      byTask.set(row.task.id, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  for (const group of groups) {
    if (group.state) {
      group.pigIds = group.rows.map((r) => r.pigId);
      group.pigNames = group.rows.map((r) => r.pigName);
      group.due = group.rows.filter((r) => r.state === 'overdue' || r.state === 'today');
      continue;
    }
    group.shared = group.rows.length > 1;
    const aggregate = aggregateCareState(group.rows);
    group.state = aggregate.state;
    group.delta = aggregate.delta;
    group.pigIds = group.rows.map((r) => r.pigId);
    group.pigNames = group.rows.map((r) => r.pigName).sort((a, b) => a.localeCompare(b));
    group.due = group.rows.filter((r) => r.state === 'overdue' || r.state === 'today');
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* v1 → v2 data migration (pure, unit tested)                          */
/* ------------------------------------------------------------------ */

/** 28 → {n:4, unit:'week'}, 30 → {n:1, unit:'month'}, 3 → {n:3, unit:'day'}. */
export function everyFromDays(days) {
  const d = Math.max(1, Math.round(Number(days) || 1));
  if (d % 30 === 0 && d >= 30) return { n: d / 30, unit: 'month' };
  if (d % 7 === 0 && d >= 7) return { n: d / 7, unit: 'week' };
  return { n: d, unit: 'day' };
}

export function taskV1ToV2(task, pigs = [], logs = [], today = todayISO()) {
  const scope = task.scope === 'household' ? 'household' : 'pigs';
  const dates = (logs || [])
    .filter((l) => l.taskId === task.id)
    .map((l) => l.date)
    .filter(Boolean)
    .sort();
  const created = String(task.createdAt || '').slice(0, 10);
  return {
    id: task.id,
    name: task.name,
    icon: task.icon || (scope === 'household' ? 'home' : 'heart'),
    every: task.every && task.every.n ? task.every : everyFromDays(task.everyDays),
    scope,
    pigIds: scope === 'household' ? [] : (pigs || []).map((p) => p.id),
    startDate: dates[0] || created || today,
    paused: false,
    archivedAt: null,
    isDefault: !!task.isDefault,
    createdAt: task.createdAt || new Date().toISOString(),
  };
}

/**
 * Transform a v1 snapshot ({pigs, tasks, logs, symptoms, photos, weights, visits})
 * into the v2 shape. Pure: blobs are passed through untouched. Used by the
 * IndexedDB upgrade and by v1 backup import.
 */
export function migrateV1Snapshot(snapshot = {}) {
  const pigs = snapshot.pigs || [];
  const logs = snapshot.logs || [];
  return {
    pigs,
    weights: snapshot.weights || [],
    visits: snapshot.visits || [],
    tasks: (snapshot.tasks || []).map((t) => taskV1ToV2(t, pigs, logs, snapshot.today)),
    logs,
    symptoms: (snapshot.symptoms || []).map((s) => ({
      id: s.id,
      pigId: s.pigId,
      title: s.title,
      status: s.status === 'resolved' ? 'resolved' : 'open',
      startDate: s.startDate || s.date,
      date: s.date || s.startDate,
      resolvedAt: s.resolvedAt || null,
      createdAt: s.createdAt || `${s.date || s.startDate || '1970-01-01'}T00:00:00.000Z`,
    })),
    photos: (snapshot.photos || []).map((p) => ({
      id: p.id,
      symptomId: p.symptomId,
      takenAt: p.takenAt,
      note: typeof p.note === 'string' ? p.note : '',
      blob: p.blob,
      createdAt: p.createdAt || null,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* weight trend                                                        */
/* ------------------------------------------------------------------ */
export function weightSummary(points) {
  if (!points || !points.length) return { latest: null, delta: null };
  const latest = points[points.length - 1];
  const prev = points.length > 1 ? points[points.length - 2] : null;
  return { latest, delta: prev ? latest.grams - prev.grams : null };
}

export const WEIGHT_ALERT_MIN_DAYS = 7;
export const WEIGHT_ALERT_MAX_DAYS = 14;
export const WEIGHT_ALERT_MIN_GRAMS = 85;
export const WEIGHT_ALERT_MIN_RATIO = 0.07;

/**
 * Gentle weight alert. Rule (documented on purpose):
 *  - compares the latest weigh-in with the most recent weigh-in that is
 *    7 to 14 days older — never a single isolated reading, never a
 *    months-long window;
 *  - fires when the drop is at least 85 g OR at least 7 % of the reference
 *    weight (one threshold alone is wrong: 85 g is 19 % of a 450 g pig and
 *    7 % of a 1.2 kg pig);
 *  - two readings on the same day can never fire (0-day gap, weight wobbles).
 * Returns null when there is no alert.
 */
export function weightDropAlert(points) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const last = points[points.length - 1];
  const candidates = points.slice(0, -1).filter((p) => {
    const days = daysBetween(p.at, last.at);
    return days >= WEIGHT_ALERT_MIN_DAYS && days <= WEIGHT_ALERT_MAX_DAYS;
  });
  if (!candidates.length) return null;
  const ref = candidates[candidates.length - 1];
  const drop = ref.grams - last.grams;
  if (drop <= 0) return null;
  const ratio = ref.grams > 0 ? drop / ref.grams : 0;
  if (drop < WEIGHT_ALERT_MIN_GRAMS && ratio < WEIGHT_ALERT_MIN_RATIO) return null;
  return {
    delta: drop, pct: ratio * 100, from: ref, to: last,
    days: daysBetween(ref.at, last.at),
  };
}

/** Guard rail before saving a weigh-in: more than 10 % off the last one? */
export function weightGuard(points, grams, maxRatio = 0.10) {
  if (!Array.isArray(points) || !points.length) return null;
  const g = Number(grams);
  if (!Number.isFinite(g) || g <= 0) return null;
  const prev = points[points.length - 1];
  if (!prev || !(prev.grams > 0)) return null;
  const ratio = Math.abs(g - prev.grams) / prev.grams;
  if (ratio <= maxRatio) return null;
  return { prev, ratio, pct: ratio * 100 };
}

/* ------------------------------------------------------------------ */
/* backup validation (pure, unit tested)                               */
/* ------------------------------------------------------------------ */

/** Ids written by Wheekly (uuid or the legacy `id-…` fallback). */
export const ID_PATTERN = /^[\w-]{8,64}$/;

export function isValidId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export function isValidISODate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const d = parseISO(value);
  return !Number.isNaN(d.getTime()) && isoDate(d) === value;
}

export function normalizeEvery(every) {
  const n = Math.min(365, Math.max(1, Math.round(Number(every && every.n) || 1)));
  const unit = ['day', 'week', 'month'].includes(every && every.unit) ? every.unit : 'day';
  return { n, unit };
}

const isStr = (v, max = 2000) => typeof v === 'string' && v.length <= max;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isBlob = (v) => typeof Blob !== 'undefined' && v instanceof Blob;

/**
 * Structural check of a v2 snapshot before it touches IndexedDB. Returns a
 * list of plain-English problems; an empty list means the backup is usable.
 * Deliberately does NOT check cross-store references: a log may legitimately
 * outlive its task (delete "keep history").
 */
export function validateSnapshot(snapshot = {}) {
  const errors = [];
  const add = (store, i, msg) => { if (errors.length < 20) errors.push(`${store}[${i}]: ${msg}`); };
  const rows = (name) => (Array.isArray(snapshot[name]) ? snapshot[name] : []);

  rows('pigs').forEach((p, i) => {
    if (!p || typeof p !== 'object') return add('pigs', i, 'not an object');
    if (!isValidId(p.id)) add('pigs', i, 'invalid id');
    if (!isStr(p.name, 80) || !p.name.trim()) add('pigs', i, 'missing name');
    if (p.birthdate != null && !isValidISODate(p.birthdate)) add('pigs', i, 'invalid birthdate');
    if (p.photo != null && !isBlob(p.photo)) add('pigs', i, 'photo is not an image');
    if (p.notes != null && !isStr(p.notes, 5000)) add('pigs', i, 'invalid notes');
  });

  rows('weights').forEach((w, i) => {
    if (!w || typeof w !== 'object') return add('weights', i, 'not an object');
    if (!isValidId(w.id)) add('weights', i, 'invalid id');
    if (!isValidId(w.pigId)) add('weights', i, 'invalid pig id');
    if (!isNum(w.grams) || w.grams < 1 || w.grams > 10000) add('weights', i, 'weight out of range');
    if (!isValidISODate(w.at)) add('weights', i, 'invalid date');
  });

  rows('tasks').forEach((t, i) => {
    if (!t || typeof t !== 'object') return add('tasks', i, 'not an object');
    if (!isValidId(t.id)) add('tasks', i, 'invalid id');
    if (!isStr(t.name, 80) || !t.name.trim()) add('tasks', i, 'missing name');
    if (!['household', 'pigs'].includes(t.scope)) add('tasks', i, 'invalid scope');
    if (!Array.isArray(t.pigIds) || t.pigIds.some((id) => !isValidId(id))) add('tasks', i, 'invalid pigIds');
    if (!isValidISODate(t.startDate)) add('tasks', i, 'invalid startDate');
    if (!t.every || !['day', 'week', 'month'].includes(t.every.unit) || !isNum(t.every.n)) add('tasks', i, 'invalid frequency');
  });

  rows('logs').forEach((l, i) => {
    if (!l || typeof l !== 'object') return add('logs', i, 'not an object');
    if (!isValidId(l.id)) add('logs', i, 'invalid id');
    if (!isValidId(l.taskId)) add('logs', i, 'invalid task id');
    if (l.pigId != null && !isValidId(l.pigId)) add('logs', i, 'invalid pig id');
    if (!isValidISODate(l.date)) add('logs', i, 'invalid date');
  });

  rows('symptoms').forEach((s, i) => {
    if (!s || typeof s !== 'object') return add('symptoms', i, 'not an object');
    if (!isValidId(s.id)) add('symptoms', i, 'invalid id');
    if (!isValidId(s.pigId)) add('symptoms', i, 'invalid pig id');
    if (!isStr(s.title, 120) || !s.title.trim()) add('symptoms', i, 'missing title');
    if (!isValidISODate(s.startDate)) add('symptoms', i, 'invalid start date');
    if (!['open', 'resolved'].includes(s.status)) add('symptoms', i, 'invalid status');
  });

  rows('photos').forEach((p, i) => {
    if (!p || typeof p !== 'object') return add('photos', i, 'not an object');
    if (!isValidId(p.id)) add('photos', i, 'invalid id');
    if (!isValidId(p.symptomId)) add('photos', i, 'invalid symptom id');
    if (!isValidISODate(p.takenAt)) add('photos', i, 'invalid date');
    if (!isBlob(p.blob)) add('photos', i, 'photo is not an image');
    if (p.note != null && !isStr(p.note, 500)) add('photos', i, 'invalid note');
  });

  rows('visits').forEach((v, i) => {
    if (!v || typeof v !== 'object') return add('visits', i, 'not an object');
    if (!isValidId(v.id)) add('visits', i, 'invalid id');
    if (!isValidId(v.pigId)) add('visits', i, 'invalid pig id');
    if (!isValidISODate(v.date)) add('visits', i, 'invalid date');
    if (!isStr(v.reason, 200) || !v.reason.trim()) add('visits', i, 'missing reason');
    if (v.cost != null && !isNum(v.cost)) add('visits', i, 'invalid cost');
    if (v.invoice != null && !isBlob(v.invoice)) add('visits', i, 'invoice is not an image');
  });

  return errors;
}
