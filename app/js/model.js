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

export function fmtMoney(n) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD',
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
 */
export function computeCareRows({ tasks, pigs, logs, today = todayISO() }) {
  const lastByKey = new Map();
  for (const l of logs || []) {
    const key = l.taskId + '|' + (l.pigId || '-');
    if (!lastByKey.has(key) || l.date > lastByKey.get(key)) lastByKey.set(key, l.date);
  }
  const rows = [];
  for (const task of tasks || []) {
    for (const target of taskTargets(task, pigs || [])) {
      const last = lastByKey.get(task.id + '|' + (target.id || '-')) || null;
      const due = last ? addFrequency(last, taskEvery(task)) : today;
      const delta = daysBetween(today, due);
      rows.push({
        task, pigId: target.id, pigName: target.name,
        last, due, delta,
        state: !last ? 'new' : dueState(delta),
        hasLog: !!last,
      });
    }
  }
  const rank = { overdue: 0, today: 1, new: 2, upcoming: 3 };
  rows.sort((a, b) => (rank[a.state] - rank[b.state]) || a.delta - b.delta || String(a.task.name).localeCompare(String(b.task.name)));
  return rows;
}

/** Human label for a care row ("3 days overdue", "Due today", …). */
export function careLabel(row) {
  const n = Math.abs(row.delta);
  if (row.state === 'overdue') return `${plural(n, 'day', 'days')} overdue`;
  if (row.state === 'today') return 'Due today';
  if (row.state === 'new') return 'No record yet';
  if (n === 1) return 'Due tomorrow';
  return `Due in ${n} days`;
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
