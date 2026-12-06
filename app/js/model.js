/* Wheekly — model.js
   Pure functions only: no DOM, no IndexedDB, no globals beyond the active
   language held by i18n (a module variable, never read from the page here).
   Everything here can (and is) tested with `node --test tests/model.test.mjs`.
   Labels and formats follow the active language; pass `lang` explicitly when
   a caller needs one fixed language. */
import { t, num, getLocale, localeTag } from './i18n/index.js';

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

/** The phone's local calendar day. Never `toISOString().slice(0,10)` — that
 *  is the UTC day, one day back between midnight and 1 am in Paris. */
export function stampDay(now = new Date()) {
  return todayISO(now);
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
export function fmtDate(iso, lang = getLocale()) {
  if (!iso) return '—';
  return parseISO(iso).toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtShort(iso, lang = getLocale()) {
  if (!iso) return '—';
  return parseISO(iso).toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short' });
}

export function fmtGrams(g, lang = getLocale()) {
  return num(Math.round(g), lang);
}

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD'];

/** The phone's own locale, used only as a currency hint. */
function deviceLocale() {
  try {
    const list = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    return String(list[0] || '');
  } catch { return ''; }
}

/**
 * EUR for a French device, GBP for en-GB, USD otherwise. Deliberately based on
 * the device locale, not on the UI language: a French person who switches the
 * app to English keeps their vet costs in euros.
 */
export function defaultCurrency(locale = '') {
  const tag = String(locale || deviceLocale() || localeTag());
  if (/^fr\b/i.test(tag)) return 'EUR';
  if (/^en-GB/i.test(tag)) return 'GBP';
  return 'USD';
}

export function fmtMoney(n, currency = defaultCurrency(), lang = getLocale()) {
  const code = CURRENCIES.includes(currency) ? currency : 'USD';
  return new Intl.NumberFormat(localeTag(lang), {
    style: 'currency', currency: code,
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
  }).format(Number(n) || 0);
}

/** "2 ans 3 mois" / "2 y 3 mo"; null when there is no birthdate. */
export function ageLabel(birthdate, now = new Date(), lang = getLocale()) {
  if (!birthdate) return null;
  const b = parseISO(birthdate);
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return null;
  const y = Math.floor(months / 12), m = months % 12;
  /* A ten-day-old Chon is "10 jours", never "0 mois". */
  if (months === 0) {
    /* Calendar days, not elapsed milliseconds: both sides are local dates. */
    const days = Math.max(0, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
      - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000));
    return t('age.days', { n: days }, lang);
  }
  if (y === 0) return t('age.months', { n: m }, lang);
  const years = t('age.years', { n: y }, lang);
  if (!m) return years;
  return t('age.years_months', { years, months: t('age.months', { n: m }, lang) }, lang);
}

/**
 * "tous les 10 jours", "toutes les 3 semaines", "chaque jour" — the phrase
 * reads inline after a name ("Choupi · tous les 10 jours"), so it stays
 * lowercase. Use `everyTitle` where it starts a line.
 */
export function everyLabel(every, lang = getLocale()) {
  const n = Math.max(1, Number(every && every.n) || 1);
  const unit = ['day', 'week', 'month'].includes(every && every.unit) ? every.unit : 'day';
  if (n === 1) return t(`every.${unit}`, {}, lang);
  return t(`every.n_${unit}`, { n }, lang);
}

/** Same phrase with a capital letter: "Tous les 10 jours", "Chaque jour". */
export function everyTitle(every, lang = getLocale()) {
  const label = everyLabel(every, lang);
  if (!label) return label;
  return label.charAt(0).toLocaleUpperCase(localeTag(lang)) + label.slice(1);
}

/* ------------------------------------------------------------------ */
/* care schedule                                                       */
/* ------------------------------------------------------------------ */

/** Pigs a task applies to. Household tasks return [null]. */
export function taskTargets(task, pigs) {
  if (task.scope === 'household') return [{ id: null, name: t('care.household'), createdAt: null }];
  const ids = Array.isArray(task.pigIds) ? task.pigIds : [];
  const list = ids.length ? pigs.filter((p) => ids.includes(p.id)) : pigs;
  return list.map((p) => ({ id: p.id, name: p.name, photo: p.photo || null, createdAt: p.createdAt || null }));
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
 * Due date = last log for that (task, pig) + frequency. Without a log:
 *  - a task with `firstDue` (the date chosen in the form) is due on that date.
 *    When it is today or in the past the row is "anchored": it shows as due
 *    today, never as late, because this first occurrence has never been
 *    missed — it is simply the starting point. Once it has been ticked, the
 *    anchoring is spent and the normal rule below applies.
 *  - otherwise the anchor is max(task.startDate, pig creation date): a task
 *    created or a pig added later never invents a "due today" pile-up.
 *
 * Archived tasks are skipped; paused tasks are returned with state 'paused'
 * so views can park them.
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
      const firstDue = !last && isValidISODate(task.firstDue) ? task.firstDue : null;
      const due = last
        ? addFrequency(last.date, taskEvery(task))
        : (firstDue || addFrequency(careAnchor(task, target, today), taskEvery(task)));
      let delta = daysBetween(today, due);
      const anchored = !!firstDue && delta <= 0;
      if (anchored) delta = 0;
      rows.push({
        task, pigId: target.id, pigName: target.name, pigPhoto: target.photo || null,
        last, due, delta,
        state: task.paused ? 'paused' : (anchored ? 'today' : dueState(delta)),
        hasLog: !!last,
        anchored,
        firstDue,
      });
    }
  }
  const rank = { overdue: 0, today: 1, upcoming: 2, paused: 3 };
  rows.sort((a, b) => (rank[a.state] - rank[b.state]) || a.delta - b.delta || taskTitle(a.task).localeCompare(taskTitle(b.task)));
  return rows;
}

/**
 * The check-in `undoLast` must remove: the most recently *written* log, not
 * the one with the latest care date. A back-dated check-in (sheet "Fait un
 * autre jour") is the latest action but carries an older `date`; sorting by
 * date would delete today's tick instead. `date` only breaks ties when an
 * import gave several rows the same `createdAt`.
 */
export function latestLog(logs = []) {
  let best = null;
  for (const log of logs || []) {
    if (!log || typeof log !== 'object') continue;
    if (!best) { best = log; continue; }
    const c = String(log.createdAt || '').localeCompare(String(best.createdAt || ''));
    if (c > 0 || (c === 0 && String(log.date || '') > String(best.date || ''))) best = log;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* form snapshots — write only what the person changed                 */
/* ------------------------------------------------------------------ */
/**
 * A file input the person never touched still yields a value: browsers mint a
 * fresh `File` (empty name, size 0) on *every* `new FormData(form)`. Compared
 * by identity, that reads as "changed" and a save would then rewrite the photo
 * (or the invoice) from a stale form — the exact last-writer-wins loss C6b is
 * about. Both sides are normalised to `null` so "no file chosen" stays equal
 * to "no file chosen"; a real pick (a name, or any byte) is kept as it is.
 */
function formValue(value) {
  if (value && typeof value === 'object' && value.name === '' && value.size === 0) return null;
  return value === undefined ? null : value;
}

/**
 * Plain image of a form's named values: Map(name -> array of values, in
 * order). Values are kept as they are (strings, or the File object of a file
 * input), so a comparison is a comparison of identity — except for an empty
 * file input, which is normalised (see `formValue`).
 */
export function formSnapshot(entries = []) {
  const map = new Map();
  for (const [name, value] of entries) {
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(formValue(value));
  }
  return map;
}

/**
 * Names of the inputs whose value differs from the snapshot taken when the
 * sheet opened. A save writes only those fields; a field the person never
 * touched is left to whatever another tab wrote.
 */
export function changedFields(before, entries = []) {
  const now = formSnapshot(entries);
  const names = new Set([...before.keys(), ...now.keys()]);
  const out = new Set();
  for (const name of names) {
    const was = before.get(name) || [];
    const is = now.get(name) || [];
    if (was.length !== is.length || was.some((v, i) => v !== is[i])) out.add(name);
  }
  return out;
}

/** Human label for a care row ("3 jours de retard", "À faire aujourd'hui", …). */
export function careLabel(row, lang = getLocale()) {
  if (row.state === 'paused') return t('care.paused_label', {}, lang);
  const n = Math.abs(row.delta);
  if (row.state === 'overdue') return t('care.days_late', { n }, lang);
  if (row.state === 'today') return t('care.due_today', {}, lang);
  if (n === 1) return t('care.due_tomorrow', {}, lang);
  return t('care.due_in', { n }, lang);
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
/* the one thing to do next                                            */
/* ------------------------------------------------------------------ */

/** Rough length of one frequency step in days — only used to rank "today". */
export function everyDays(task) {
  const e = taskEvery(task);
  const n = Math.max(1, Number(e.n) || 1);
  if (e.unit === 'week') return n * 7;
  if (e.unit === 'month') return n * 30;
  return n;
}

/**
 * The single action Today opens on. Pure and deterministic:
 *   1. the oldest overdue group (most negative delta);
 *   2. otherwise the most frequent group due today (smallest step);
 *   3. otherwise null.
 * Ties break on the translated title so two renders never disagree.
 */
export function nextCareGroup(groups = []) {
  const live = (groups || []).filter((g) => g && g.task && !g.task.archivedAt && g.state !== 'paused');
  const rank = (a, b) => taskTitle(a.task).localeCompare(taskTitle(b.task));
  const overdue = live.filter((g) => g.state === 'overdue').sort((a, b) => (a.delta - b.delta) || rank(a, b));
  if (overdue.length) return overdue[0];
  const dueToday = live.filter((g) => g.state === 'today');
  if (!dueToday.length) return null;
  return dueToday.sort((a, b) => (everyDays(a.task) - everyDays(b.task)) || rank(a, b))[0];
}

/** Groups in "what to do now", in display order, hero included. */
export function attentionGroups(groups = []) {
  return (groups || []).filter((g) => g && g.task && g.state !== 'paused' && !g.task.archivedAt
    && (g.state === 'overdue' || g.state === 'today'));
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
 *
 * Ticking a shared task for one pig must leave a line that speaks about the
 * pigs still to do: `due` / `dueNames` hold only the pigs due now, and
 * `doneToday` holds the ones already ticked today (shown folded, never
 * proposed again). When every pig is done, `due` is empty and the group drops
 * out of the "to do" lists by itself.
 */
export function groupCareRows(rows = [], today = todayISO()) {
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
  const isDue = (r) => r.state === 'overdue' || r.state === 'today';
  for (const group of groups) {
    if (!group.state) {
      group.shared = group.rows.length > 1;
      const aggregate = aggregateCareState(group.rows);
      group.state = aggregate.state;
      group.delta = aggregate.delta;
      group.pigIds = group.rows.map((r) => r.pigId);
      group.pigNames = group.rows.map((r) => r.pigName).sort((a, b) => a.localeCompare(b));
    }
    group.due = group.rows.filter(isDue);
    group.duePigIds = group.due.map((r) => r.pigId);
    group.dueNames = group.due.map((r) => r.pigName).sort((a, b) => a.localeCompare(b));
    group.doneToday = group.rows.filter((r) => !isDue(r) && r.last
      && String(r.last.date) === String(today));
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* default task names — stable keys, never user data                   */
/* ------------------------------------------------------------------ */

/**
 * The three seeded care tasks carry a stable `nameKey`; their display name is
 * translated at render time. `name` stays in the record so old builds and old
 * backups keep reading it, and a task the person renamed (nameKey cleared by
 * saveTask) is shown exactly as typed.
 */
export const DEFAULT_TASK_KEYS = ['vitamin_c', 'nail_trim', 'cage_clean'];

/** Every stored spelling of a default name, both languages, any past version. */
export const DEFAULT_TASK_NAMES = {
  vitamin_c: ['Vitamin C', 'Vitamine C'],
  nail_trim: ['Nail trim', 'Couper les griffes', 'Griffes'],
  cage_clean: ['Cage clean', 'Nettoyer la cage', 'Litière', 'Cage'],
};

/** Display name of a care task: translated default, or the user's own text. */
export function taskTitle(task, lang = getLocale()) {
  if (!task) return '';
  if (task.nameKey && DEFAULT_TASK_KEYS.includes(task.nameKey)) return t(`task.${task.nameKey}`, {}, lang);
  return task.name || '';
}

/** Stable key for a default task recognised by its stored name, else null. */
export function taskKeyForName(name) {
  const wanted = String(name || '').trim();
  if (!wanted) return null;
  for (const key of DEFAULT_TASK_KEYS) {
    if (DEFAULT_TASK_NAMES[key].includes(wanted)) return key;
  }
  return null;
}

/**
 * Non-destructive: add `nameKey` to seeded tasks that still carry a default
 * name and have no key yet (databases and backups written before i18n). A
 * renamed task is left alone, and `name` is never rewritten.
 */
export function migrateTaskNames(tasks = []) {
  let changed = false;
  const out = (tasks || []).map((task) => {
    if (!task || task.nameKey) return task;
    const key = task.isDefault ? taskKeyForName(task.name) : null;
    if (!key) return task;
    changed = true;
    return { ...task, nameKey: key };
  });
  return changed ? out : tasks;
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
  const nameKey = task.isDefault ? taskKeyForName(task.name) : null;
  return {
    id: task.id,
    name: task.name,
    ...(nameKey ? { nameKey } : {}),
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

/**
 * Settings block of a backup, in the shape the app expects today.
 * v1 wrote the palette as a bare string (`theme: "sage"`); v2 writes the whole
 * theme object. Spreading a string into a theme produces an object with one
 * key per letter, which silently loses the palette — so normalise here, once,
 * for both imports and tests. Unknown or damaged fields are dropped rather
 * than trusted.
 */
const BACKUP_PALETTES = ['cream', 'sage', 'lavender', 'apricot', 'dusk', 'custom'];
/** Calendar export choices. Every field defaults to on, including the alarm. */
export const CALENDAR_DEFAULTS = { care: true, treatments: true, birthdays: true, appointments: true, alarm: true };

/** Tolerant shape for localStorage and old backups: missing means default. */
export function normalizeCalendarPrefs(raw) {
  const out = { ...CALENDAR_DEFAULTS };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const key of Object.keys(CALENDAR_DEFAULTS)) {
      if (typeof raw[key] === 'boolean') out[key] = raw[key];
    }
  }
  return out;
}

/* Local care reminders. The toggle is OFF by default, always: a reminder that
   starts itself is not a calm app. `lastSent` maps a task id to the local day
   it was last announced, so a reload never rings the same care twice. */
export const NOTIF_DEFAULTS = { enabled: false, lastSent: {} };
const LOCAL_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Tolerant shape for a stored pref or a backup: anything odd reads as off. */
export function normalizeNotifPrefs(raw) {
  const out = { enabled: false, lastSent: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  out.enabled = raw.enabled === true;
  const sent = raw.lastSent;
  if (sent && typeof sent === 'object' && !Array.isArray(sent)) {
    for (const [taskId, date] of Object.entries(sent)) {
      if (typeof taskId !== 'string' || !taskId) continue;
      if (typeof date !== 'string' || !LOCAL_DAY.test(date)) continue;
      out.lastSent[taskId] = date;
    }
  }
  return out;
}

export function normalizeBackupSettings(settings) {
  if (!settings || typeof settings !== 'object') return null;
  const out = {};
  const theme = settings.theme;
  if (typeof theme === 'string' && BACKUP_PALETTES.includes(theme)) {
    out.theme = { palette: theme };
  } else if (theme && typeof theme === 'object' && !Array.isArray(theme)) {
    const clean = {};
    if (BACKUP_PALETTES.includes(theme.palette)) clean.palette = theme.palette;
    if (/^#[0-9a-f]{6}$/i.test(String(theme.custom || ''))) clean.custom = theme.custom;
    if (['light', 'dark', 'system'].includes(theme.mode)) clean.mode = theme.mode;
    if (Object.keys(clean).length) out.theme = clean;
  }
  if (['fr', 'en', 'system'].includes(settings.lang)) out.lang = settings.lang;
  if (['comfortable', 'compact'].includes(settings.density)) out.density = settings.density;
  if (CURRENCIES.includes(settings.currency)) out.currency = settings.currency;
  if (typeof settings.lastExport === 'string' && /^\d{4}-\d{2}-\d{2}/.test(settings.lastExport)) out.lastExport = settings.lastExport;
  if (settings.calendar && typeof settings.calendar === 'object' && !Array.isArray(settings.calendar)) {
    out.calendar = normalizeCalendarPrefs(settings.calendar);
  }
  /* Additive only: a backup written before reminders simply has no block, and
     an imported one never switches a reminder on by itself. */
  if (settings.notif && typeof settings.notif === 'object' && !Array.isArray(settings.notif)) {
    out.notif = normalizeNotifPrefs(settings.notif);
  }
  return Object.keys(out).length ? out : null;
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
/* health concerns, treatments and how long things have lasted         */
/* ------------------------------------------------------------------ */

/**
 * A treatment is free text on purpose: Wheekly keeps a log, it never suggests
 * a dose or a schedule. These are the only limits — field lengths — so a long
 * name wraps instead of overflowing, and nothing is ever prefilled.
 */
export const TREATMENT_LIMITS = { name: 80, dose: 60, form: 60, frequency: 80, notes: 600 };
export const TREATMENT_STATUSES = ['active', 'done'];

/** Last day of a treatment: an explicit end, else start + its day count. */
export function treatmentEnd(treatment) {
  if (!treatment) return null;
  if (isValidISODate(treatment.endDate)) return treatment.endDate;
  const days = Number(treatment.durationDays);
  if (Number.isInteger(days) && days >= 1 && isValidISODate(treatment.startDate)) {
    return addDays(treatment.startDate, days);
  }
  return null;
}

/**
 * 'active' or 'done'. A manually finished treatment stays done; otherwise the
 * end date decides once the day is past. Nothing is written here.
 */
export function treatmentStatus(treatment, today = todayISO()) {
  if (!treatment) return 'done';
  if (treatment.status === 'done') return 'done';
  const end = treatmentEnd(treatment);
  if (end && String(today) > end) return 'done';
  return 'active';
}

export function treatmentIsActive(treatment, today = todayISO()) {
  return treatmentStatus(treatment, today) === 'active';
}

/** "6 jours", "3 semaines", "4 mois", "1 an" — plural-safe, no NaN. */
export function durationLabel(days, lang = getLocale()) {
  const n = Math.max(1, Math.round(Number(days) || 1));
  if (n < 14) return t('duration.days', { n }, lang);
  if (n < 60) return t('duration.weeks', { n: Math.max(2, Math.round(n / 7)) }, lang);
  if (n < 365) return t('duration.months', { n: Math.max(2, Math.round(n / 30.44)) }, lang);
  return t('duration.years', { n: Math.max(1, Math.round(n / 365)) }, lang);
}

/**
 * "depuis 6 jours" / "depuis aujourd'hui" / "dans 3 jours" / "depuis le
 * 12 nov.". Day one is the start day itself, so a treatment begun today reads
 * "depuis aujourd'hui", never "depuis 1 jour". Past 60 days the exact date
 * says more than a rounded month.
 */
export function sinceLabel(startISO, today = todayISO(), lang = getLocale()) {
  if (!isValidISODate(startISO)) return null;
  const delta = daysBetween(startISO, today);
  if (delta < 0) return t('duration.starts_in', { d: durationLabel(-delta, lang) }, lang);
  if (delta === 0) return t('duration.since_today', {}, lang);
  const days = delta + 1;
  /* Past a year the exact date says more than "13 mois". */
  if (days >= 365) return t('duration.since_date', { date: fmtShort(startISO, lang) }, lang);
  return t('duration.since', { d: durationLabel(days, lang) }, lang);
}

/** Whole days a start/end pair covers; the two dates count once. */
export function spanDays(startISO, endISO) {
  if (!isValidISODate(startISO) || !isValidISODate(endISO)) return null;
  return Math.max(1, daysBetween(startISO, endISO));
}

/** "du 12 nov. au 20 nov. · 8 jours" — read-only, never a judgement. */
export function spanLabel(startISO, endISO, lang = getLocale()) {
  const days = spanDays(startISO, endISO);
  if (!days) return null;
  return t('duration.from_to', {
    start: fmtShort(startISO, lang),
    end: fmtShort(endISO, lang),
    d: durationLabel(days, lang),
  }, lang);
}

/** The "since / how long" line of one health concern. */
export function concernTiming(concern, today = todayISO(), lang = getLocale()) {
  if (!concern) return null;
  const start = concern.startDate || concern.date;
  if (concern.status === 'resolved') {
    const end = String(concern.resolvedAt || today).slice(0, 10);
    return { state: 'done', label: spanLabel(start, end, lang) || sinceLabel(start, today, lang) };
  }
  return { state: 'open', label: sinceLabel(start, today, lang) };
}

/** Structured frequency fallback when only "N times a day" was chosen. */
export function perDayLabel(n, lang = getLocale()) {
  const count = Math.min(24, Math.max(1, Math.round(Number(n) || 1)));
  return t('treatment.per_day', { n: count }, lang);
}

/**
 * Doses taken: `doses` is an optional list of `{date, at}` entries, one per
 * tap. `date` is the *local* calendar day of the tap, stored at write time, so
 * the daily counter resets at the phone's own midnight and a timezone change
 * never shuffles yesterday's doses into today.
 */
export const MAX_DOSES = 2000;

export function normalizeDoses(doses) {
  if (!Array.isArray(doses)) return [];
  const out = [];
  for (const dose of doses) {
    if (!dose || typeof dose !== 'object') continue;
    if (!isValidISODate(dose.date)) continue;
    if (typeof dose.at !== 'string' || Number.isNaN(new Date(dose.at).getTime())) continue;
    out.push({ date: dose.date, at: dose.at });
    if (out.length >= MAX_DOSES) break;
  }
  return out;
}

/** How many doses a day the treatment asks for (0 = not a multi-dose course). */
export function doseTarget(treatment) {
  const n = Number(treatment && treatment.perDay);
  if (!Number.isInteger(n) || n < 1 || n > 24) return 0;
  return n;
}

/** Doses logged for one local day. Pure; never mutates the record. */
export function dosesOn(treatment, iso = todayISO()) {
  const list = treatment && Array.isArray(treatment.doses) ? treatment.doses : [];
  return list.filter((d) => d && d.date === iso);
}

/** "1 sur 2" — the counter, never a judgement. */
export function doseProgress(treatment, iso = todayISO(), lang = getLocale()) {
  const total = doseTarget(treatment);
  if (!total) return null;
  const done = Math.min(total, dosesOn(treatment, iso).length);
  return { done, total, label: t('dose.count', { n: done, total }, lang) };
}

/**
 * Does the counter belong on screen today? Only a running multi-dose course,
 * between its first and last day. Missing a dose is never signalled: the
 * counter simply keeps saying "0 sur 2".
 */
export function doseActive(treatment, today = todayISO()) {
  /* A single daily dose is an ordinary treatment line, not a counter. */
  if (doseTarget(treatment) < 2) return false;
  if (treatmentStatus(treatment, today) !== 'active') return false;
  return !isValidISODate(treatment.startDate) || treatment.startDate <= today;
}

/** New doses list with one entry appended at `now` (local day of the phone). */
export function addDose(treatment, now = new Date()) {
  const list = normalizeDoses(treatment && treatment.doses);
  return [...list, { date: isoDate(now), at: now.toISOString() }].slice(-MAX_DOSES);
}

/** New doses list without the last entry logged on `iso`. */
export function removeDose(treatment, iso = todayISO()) {
  const list = normalizeDoses(treatment && treatment.doses);
  const index = list.map((d) => d.date).lastIndexOf(iso);
  if (index < 0) return list;
  return [...list.slice(0, index), ...list.slice(index + 1)];
}

/** What the person typed for the frequency, else the structured count. */
export function treatmentFrequency(treatment, lang = getLocale()) {
  const free = String(treatment && treatment.frequency || '').trim();
  if (free) return free;
  if (treatment && Number(treatment.perDay) >= 1) return perDayLabel(treatment.perDay, lang);
  return '';
}

/**
 * Everything the UI needs about a treatment's timeline:
 *  - active with an end: "depuis 4 jours, jour 4 sur 10" + "il reste 3 jours";
 *  - active without one: "depuis 4 jours";
 *  - done: "du 2 déc. au 12 déc. · 10 jours".
 * No phrase ever judges the length.
 */
export function treatmentTiming(treatment, today = todayISO(), lang = getLocale()) {
  const state = treatmentStatus(treatment, today);
  const start = treatment && treatment.startDate;
  const end = treatmentEnd(treatment);
  if (!isValidISODate(start)) return { state, since: null, day: null, total: null, remaining: null, span: null };
  const since = sinceLabel(start, today, lang);
  if (state === 'done') {
    return {
      state, since: null, day: null, total: end ? spanDays(start, end) : null,
      remaining: 0, span: end ? spanLabel(start, end, lang) : since,
    };
  }
  if (end) {
    const total = Math.max(1, spanDays(start, end) || 1);
    const day = Math.min(total, Math.max(1, daysBetween(start, today) + 1));
    /* Days left after today, so "jour 5 sur 10" and "il reste 5 jours" agree. */
    const left = Math.max(0, total - day);
    return {
      state, since, day, total,
      remaining: left,
      remainingLabel: left <= 0 ? t('duration.last_day', {}, lang)
        : t('duration.remaining', { n: left }, lang),
      span: null,
    };
  }
  return { state, since, day: null, total: null, remaining: null, span: null };
}

/** One line for a list: "Antibiotique · 0,5 ml · 2 fois par jour · jusqu'au 12 déc." */
export function treatmentSummary(treatment, today = todayISO(), lang = getLocale()) {
  if (!treatment) return '';
  const state = treatmentStatus(treatment, today);
  const end = treatmentEnd(treatment);
  const parts = [
    String(treatment.name || '').trim(),
    String(treatment.dose || '').trim(),
    treatmentFrequency(treatment, lang),
  ].filter(Boolean);
  if (end && state === 'active') parts.push(t('treatment.until', { date: fmtShort(end, lang) }, lang));
  if (end && state === 'done') parts.push(t('treatment.done_on', { date: fmtShort(end, lang) }, lang));
  return parts.join(' · ');
}

/** Live recap under the treatment form: "Pendant 10 jours, jusqu'au 12 déc." */
export function treatmentRecap(fields = {}, lang = getLocale()) {
  const start = isValidISODate(fields.startDate) ? fields.startDate : todayISO();
  const days = Number(fields.durationDays);
  const end = isValidISODate(fields.endDate) ? fields.endDate : null;
  if (Number.isInteger(days) && days >= 1) {
    return t('form.treatment.recap_days', {
      n: days, date: fmtShort(addDays(start, days), lang),
    }, lang);
  }
  if (end) return t('form.treatment.recap_end', { date: fmtShort(end, lang) }, lang);
  return t('form.treatment.recap_open', {}, lang);
}

/** Active treatments of one concern (or of a Chon when concernId is null). */
export function activeTreatments(treatments = [], today = todayISO()) {
  return (treatments || []).filter((x) => treatmentStatus(x, today) === 'active');
}

/** Open health concerns of one Chon, newest first. */
export function openConcerns(symptoms = [], pigId = '') {
  return (symptoms || [])
    .filter((s) => s && s.pigId === pigId && s.status !== 'resolved')
    .sort((a, b) => String(b.startDate || b.date || '').localeCompare(String(a.startDate || a.date || '')));
}

/** Care tasks still active for one concern: what "resolve" may offer to archive. */
export function tasksForConcern(tasks = [], concernId = '') {
  return (tasks || []).filter((t) => t && t.concernId === concernId && !t.archivedAt);
}

/**
 * Concerns a vet visit may be attached to: the open ones, plus the ones
 * resolved within `days` — a check-up often follows a concern that just
 * settled. Open concerns come first, newest first inside each group.
 */
export function visitConcerns(symptoms = [], pigId = '', today = todayISO(), days = 90) {
  const cutoff = addDays(today, -Math.max(0, Number(days) || 0));
  return (symptoms || [])
    .filter((s) => s && s.pigId === pigId && (s.status !== 'resolved'
      || String(s.resolvedAt || s.date || s.startDate || '').slice(0, 10) >= cutoff))
    .sort((a, b) => {
      const openA = a.status === 'resolved' ? 1 : 0;
      const openB = b.status === 'resolved' ? 1 : 0;
      return (openA - openB) || String(b.startDate || b.date || '').localeCompare(String(a.startDate || a.date || ''));
    });
}

/**
 * Care rows minus the reminders whose treatment is over. A linked task is
 * hidden at read time, so finishing a treatment never edits or deletes any
 * other care task. Pure: the same rule runs in the app and in the tests.
 */
export function dropDoneTreatmentRows(rows = [], treatments = [], today = todayISO()) {
  const doneIds = new Set((treatments || [])
    .filter((x) => treatmentStatus(x, today) !== 'active')
    .map((x) => x.id));
  return (rows || []).filter((r) => !r.task.treatmentId || !doneIds.has(r.task.treatmentId));
}

/** Stable shape for a treatment read from a backup, old build or form. */
export function normalizeTreatment(treatment = {}) {
  const out = {
    id: treatment.id,
    pigId: treatment.pigId,
    symptomId: treatment.symptomId || null,
    name: String(treatment.name || '').trim(),
    dose: String(treatment.dose || '').trim(),
    form: String(treatment.form || '').trim(),
    frequency: String(treatment.frequency || '').trim(),
    perDay: Number.isInteger(Number(treatment.perDay)) && Number(treatment.perDay) >= 1
      ? Math.min(24, Number(treatment.perDay)) : null,
    startDate: isValidISODate(treatment.startDate) ? treatment.startDate : todayISO(),
    endDate: isValidISODate(treatment.endDate) ? treatment.endDate : null,
    durationDays: Number.isInteger(Number(treatment.durationDays)) && Number(treatment.durationDays) >= 1
      ? Math.min(3650, Number(treatment.durationDays)) : null,
    status: treatment.status === 'done' ? 'done' : 'active',
    notes: String(treatment.notes || '').trim(),
    remind: !!treatment.remind,
    taskId: isValidId(treatment.taskId) ? treatment.taskId : null,
    /* Optional dose log: one entry per tap. Absent in older records — the
       field is additive, and an empty list means "nothing logged yet". */
    doses: normalizeDoses(treatment.doses),
    createdAt: typeof treatment.createdAt === 'string' ? treatment.createdAt : null,
  };
  return out;
}

/**
 * v2 → v3 is additive: every existing store keeps its rows untouched, and a
 * backup written before treatments simply gains an empty list. Pure; used by
 * the import path and by tests.
 */
export function migrateSnapshotToV3(snapshot = {}) {
  const out = { ...snapshot };
  out.treatments = Array.isArray(snapshot.treatments)
    ? snapshot.treatments.map((x) => normalizeTreatment(x))
    : [];
  return out;
}

/* ------------------------------------------------------------------ */
/* vet appointments (v4)                                               */
/* ------------------------------------------------------------------ */

/**
 * An appointment is free text and belongs to one Chon, exactly like a visit.
 * `date: null` is the "à prendre" state: the visit is planned but no day has
 * been fixed. Nothing here ever judges how long a date has been pending.
 */
export const APPOINTMENT_LIMITS = { title: 120, place: 120, notes: 600 };
export const APPOINTMENT_STATUSES = ['open', 'done', 'cancelled'];
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTime(value) {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/** Stable record shape for an appointment read from a form or a backup. */
export function normalizeAppointment(appointment = {}) {
  const date = isValidISODate(appointment.date) ? appointment.date : null;
  return {
    id: appointment.id,
    pigId: appointment.pigId,
    title: String(appointment.title || '').trim(),
    status: APPOINTMENT_STATUSES.includes(appointment.status) ? appointment.status : 'open',
    date,
    /* A time only means something with a date. */
    time: date && isValidTime(appointment.time) ? appointment.time : null,
    place: String(appointment.place || '').trim(),
    notes: String(appointment.notes || '').trim(),
    concernId: isValidId(appointment.concernId) ? appointment.concernId : null,
    visitId: isValidId(appointment.visitId) ? appointment.visitId : null,
    createdAt: typeof appointment.createdAt === 'string' ? appointment.createdAt : null,
    doneAt: typeof appointment.doneAt === 'string' ? appointment.doneAt : null,
  };
}

/** Still waiting: not done, not cancelled, and its day (if any) has not passed. */
export function appointmentIsUpcoming(appointment, today = todayISO()) {
  if (!appointment || appointment.status !== 'open') return false;
  return !isValidISODate(appointment.date) || appointment.date >= today;
}

/** Its day is gone but nobody logged the visit yet. Never called "late". */
export function appointmentIsPast(appointment, today = todayISO()) {
  if (!appointment || appointment.status !== 'open') return false;
  return isValidISODate(appointment.date) && appointment.date < today;
}

/**
 * Upcoming appointments, in reading order: dated ones first (date, then time,
 * then creation), undated "à prendre" ones last. A date is never invented for
 * an undated row, so it cannot drift into the past.
 */
export function upcomingAppointments(appointments = [], today = todayISO()) {
  return (appointments || [])
    .filter((a) => appointmentIsUpcoming(a, today))
    .sort((a, b) => {
      const ad = a.date || '';
      const bd = b.date || '';
      if (ad && !bd) return -1;
      if (!ad && bd) return 1;
      if (ad !== bd) return ad.localeCompare(bd);
      const at = a.time || '';
      const bt = b.time || '';
      if (at !== bt) return at.localeCompare(bt);
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
}

/**
 * The Véto reading order: future dated rows ascending, then the ones whose
 * day has passed (most recent first — they still need their visit logged),
 * then the "à prendre" rows. Nothing is dropped, nothing is called late.
 */
export function vetAppointmentRows(appointments = [], today = todayISO()) {
  const open = upcomingAppointments(appointments, today);
  const dated = open.filter((a) => !!a.date);
  const undated = open.filter((a) => !a.date);
  const past = (appointments || [])
    .filter((a) => appointmentIsPast(a, today))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return [...dated, ...past, ...undated];
}

/** Appointments to show on Today: those planned today or tomorrow. */
export function appointmentsForToday(appointments = [], today = todayISO(), days = 1) {
  const limit = addDays(today, days);
  return upcomingAppointments(appointments, today)
    .filter((a) => a.date && a.date >= today && a.date <= limit)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
}

/** "14 h", "14 h 30" / "2:30 PM" — '' when the time is unreadable. */
export function clockLabel(time, lang = getLocale()) {
  if (!isValidTime(time)) return '';
  const [hRaw, minute] = String(time).split(':');
  const h = Number(hRaw);
  if (lang === 'en') {
    /* en-GB reads the clock in 24 hours: "14:00", "09:05". */
    const hh = String(h).padStart(2, '0');
    return minute === '00' ? t('when.clock', { h: hh }, lang) : t('when.clock_min', { h: hh, m: minute }, lang);
  }
  return minute === '00' ? t('when.clock', { h }, lang) : t('when.clock_min', { h, m: minute }, lang);
}

/**
 * How an appointment reads in words: "aujourd'hui à 14 h", "demain",
 * "dans 3 jours". Plural-safe through Intl.PluralRules, and null (never NaN)
 * when no date is fixed.
 */
export function appointmentWhen(appointment, today = todayISO(), lang = getLocale()) {
  if (!appointment || !isValidISODate(appointment.date)) return null;
  const delta = daysBetween(today, appointment.date);
  const time = clockLabel(appointment.time, lang);
  if (delta === 0) return t(time ? 'when.today_at' : 'when.today', { time }, lang);
  if (delta === 1) return t(time ? 'when.tomorrow_at' : 'when.tomorrow', { time }, lang);
  if (delta === -1) return t('when.yesterday', {}, lang);
  if (delta < 0) return t('when.days_ago', { n: -delta }, lang);
  if (delta <= 60) return time ? t('when.in_days_at', { n: delta, time }, lang) : t('when.in_days', { n: delta }, lang);
  return t('when.on_date', { date: fmtShort(appointment.date, lang) }, lang);
}

/**
 * v3 → v4 is additive: appointments arrive as a new list, every existing row
 * keeps its shape. A backup written before v4 imports with none.
 */
export function migrateSnapshotToV4(snapshot = {}) {
  const out = migrateSnapshotToV3(snapshot);
  out.appointments = Array.isArray(snapshot.appointments)
    ? snapshot.appointments.map((a) => normalizeAppointment(a))
    : [];
  return out;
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

/** Highest "tous les N" we accept: one year, so a typo never means decades. */
export const MAX_EVERY_N = 365;

/** Strict check of what the person typed: a whole number from 1 to 365. */
export function isValidFrequencyInput(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return false;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_EVERY_N;
}

const isStr = (v, max = 2000) => typeof v === 'string' && v.length <= max;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isBlob = (v) => typeof Blob !== 'undefined' && v instanceof Blob;
/* ISO timestamp written by Wheekly (`new Date().toISOString()`). Import must
   not trust an arbitrary truthy value: `createdAt: {}` breaks sorting, and a
   string like "hier" ends up printed verbatim. */
const isStamp = (v) => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

/** Stores a backup may carry, in export order. Shared with the import check. */
export const BACKUP_STORES = ['pigs', 'weights', 'tasks', 'logs', 'symptoms', 'photos', 'treatments', 'visits', 'appointments'];

/** Care icon names offered by the task form. */
export const TASK_ICONS = ['heart', 'pill', 'scissors', 'basket', 'home', 'note', 'leaf', 'scale', 'camera', 'receipt'];

/**
 * Repair the cross-store references of an imported snapshot instead of
 * refusing the whole file: a care task pointing at a Chon that no longer
 * exists would be invisible everywhere, and a treatment or visit linked to an
 * unknown concern would lose its link silently. Mirrors deletePig (prune
 * pigIds, archive when the list empties) and deleteSymptom (detach
 * symptomId/concernId). Pure; returns a new snapshot plus repair counts.
 */
export function repairSnapshotRefs(snapshot = {}, now = new Date().toISOString()) {
  const out = { ...snapshot };
  const repairs = { tasks: 0, archived: 0, concerns: 0, links: 0 };
  const pigIds = new Set((Array.isArray(out.pigs) ? out.pigs : []).map((p) => p && p.id).filter(Boolean));
  const concernIds = new Set((Array.isArray(out.symptoms) ? out.symptoms : []).map((s) => s && s.id).filter(Boolean));
  const taskIds = new Set((Array.isArray(out.tasks) ? out.tasks : []).map((x) => x && x.id).filter(Boolean));
  const visitIds = new Set((Array.isArray(out.visits) ? out.visits : []).map((v) => v && v.id).filter(Boolean));

  out.tasks = (Array.isArray(out.tasks) ? out.tasks : []).map((task) => {
    if (!task || typeof task !== 'object') return task;
    const next = { ...task };
    if (Array.isArray(next.pigIds)) {
      const kept = next.pigIds.filter((id) => pigIds.has(id));
      if (kept.length !== next.pigIds.length) {
        repairs.tasks += 1;
        next.pigIds = kept;
        if (!kept.length && next.scope === 'pigs' && !next.archivedAt) {
          next.archivedAt = now;
          repairs.archived += 1;
        }
      }
    }
    if (next.concernId != null && !concernIds.has(next.concernId)) {
      next.concernId = null;
      repairs.concerns += 1;
    }
    return next;
  });

  out.treatments = (Array.isArray(out.treatments) ? out.treatments : []).map((x) => {
    if (!x || typeof x !== 'object') return x;
    let next = x;
    if (next.symptomId != null && !concernIds.has(next.symptomId)) {
      next = { ...next, symptomId: null }; repairs.concerns += 1;
    }
    if (next.taskId != null && !taskIds.has(next.taskId)) {
      next = { ...next, taskId: null }; repairs.links += 1;
    }
    return next;
  });

  out.visits = (Array.isArray(out.visits) ? out.visits : []).map((v) => {
    if (!v || typeof v !== 'object') return v;
    if (v.symptomId != null && !concernIds.has(v.symptomId)) { repairs.concerns += 1; return { ...v, symptomId: null }; }
    return v;
  });

  out.appointments = (Array.isArray(out.appointments) ? out.appointments : []).map((a) => {
    if (!a || typeof a !== 'object') return a;
    let next = a;
    if (next.concernId != null && !concernIds.has(next.concernId)) {
      next = { ...next, concernId: null }; repairs.concerns += 1;
    }
    if (next.visitId != null && !visitIds.has(next.visitId)) {
      next = { ...next, visitId: null }; repairs.links += 1;
    }
    return next;
  });

  return { snapshot: out, repairs };
}

/** True when repairSnapshotRefs actually changed something. */
export function hasRepairs(repairs = {}) {
  return Object.values(repairs).some((n) => Number(n) > 0);
}

/**
 * Structural check of a v2 snapshot before it touches IndexedDB. Returns a
 * list of plain-English problems; an empty list means the backup is usable.
 * Ids must be unique inside each store: the import writes rows with `put`, so
 * a duplicate id would silently drop the first row. Cross-store references
 * are repaired by repairSnapshotRefs *before* this check; a log still
 * legitimately outlives its task.
 */
export function validateSnapshot(snapshot = {}) {
  const errors = [];
  const add = (store, i, code) => {
    if (errors.length >= 20) return;
    const section = t(`backup.section.${store}`);
    errors.push(t('backup.error_line', { section, n: i + 1, msg: t(`validate.${code}`) }));
  };
  const rows = (name) => (Array.isArray(snapshot[name]) ? snapshot[name] : []);

  rows('pigs').forEach((p, i) => {
    if (!p || typeof p !== 'object') return add('pigs', i, 'not_object');
    if (!isValidId(p.id)) add('pigs', i, 'invalid_id');
    if (!isStr(p.name, 80) || !p.name.trim()) add('pigs', i, 'missing_name');
    if (p.birthdate != null && !isValidISODate(p.birthdate)) add('pigs', i, 'invalid_birthdate');
    if (p.photo != null && !isBlob(p.photo)) add('pigs', i, 'not_image');
    if (p.notes != null && !isStr(p.notes, 5000)) add('pigs', i, 'invalid_notes');
  });

  rows('weights').forEach((w, i) => {
    if (!w || typeof w !== 'object') return add('weights', i, 'not_object');
    if (!isValidId(w.id)) add('weights', i, 'invalid_id');
    if (!isValidId(w.pigId)) add('weights', i, 'invalid_pig_id');
    if (!isNum(w.grams) || w.grams < 1 || w.grams > 10000) add('weights', i, 'weight_range');
    if (!isValidISODate(w.at)) add('weights', i, 'invalid_date');
    if (w.createdAt != null && !isStamp(w.createdAt)) add('weights', i, 'invalid_created_at');
  });

  rows('tasks').forEach((t, i) => {
    if (!t || typeof t !== 'object') return add('tasks', i, 'not_object');
    if (!isValidId(t.id)) add('tasks', i, 'invalid_id');
    if (!isStr(t.name, 80) || !t.name.trim()) add('tasks', i, 'missing_name');
    if (!['household', 'pigs'].includes(t.scope)) add('tasks', i, 'invalid_scope');
    if (!Array.isArray(t.pigIds) || t.pigIds.some((id) => !isValidId(id))) add('tasks', i, 'invalid_pig_ids');
    if (!isValidISODate(t.startDate)) add('tasks', i, 'invalid_start_date');
    if (t.firstDue != null && !isValidISODate(t.firstDue)) add('tasks', i, 'invalid_first_due');
    if (!t.every || !['day', 'week', 'month'].includes(t.every.unit) || !isNum(t.every.n)) add('tasks', i, 'invalid_frequency');
    if (t.concernId != null && !isValidId(t.concernId)) add('tasks', i, 'invalid_concern_id');
    /* A truthy archivedAt hides the task from every screen for good. */
    if (t.archivedAt != null && !isStamp(t.archivedAt)) add('tasks', i, 'invalid_archived_at');
    if (t.paused != null && typeof t.paused !== 'boolean') add('tasks', i, 'invalid_paused');
    if (t.icon != null && !TASK_ICONS.includes(t.icon)) add('tasks', i, 'invalid_icon');
  });

  rows('logs').forEach((l, i) => {
    if (!l || typeof l !== 'object') return add('logs', i, 'not_object');
    if (!isValidId(l.id)) add('logs', i, 'invalid_id');
    if (!isValidId(l.taskId)) add('logs', i, 'invalid_task_id');
    if (l.pigId != null && !isValidId(l.pigId)) add('logs', i, 'invalid_pig_id');
    if (!isValidISODate(l.date)) add('logs', i, 'invalid_date');
    if (l.createdAt != null && !isStamp(l.createdAt)) add('logs', i, 'invalid_created_at');
  });

  rows('symptoms').forEach((s, i) => {
    if (!s || typeof s !== 'object') return add('symptoms', i, 'not_object');
    if (!isValidId(s.id)) add('symptoms', i, 'invalid_id');
    if (!isValidId(s.pigId)) add('symptoms', i, 'invalid_pig_id');
    if (!isStr(s.title, 120) || !s.title.trim()) add('symptoms', i, 'missing_title');
    if (!isValidISODate(s.startDate)) add('symptoms', i, 'invalid_start_date');
    /* `date` is the pre-v3 name and still a fallback in views; it must not
       print "Invalid Date" when it is present. */
    if (s.date != null && !isValidISODate(s.date)) add('symptoms', i, 'invalid_date');
    if (s.resolvedAt != null && !isValidISODate(String(s.resolvedAt).slice(0, 10))) add('symptoms', i, 'invalid_resolved_at');
    if (!['open', 'resolved'].includes(s.status)) add('symptoms', i, 'invalid_status');
    if (s.notes != null && !isStr(s.notes, 1200)) add('symptoms', i, 'invalid_notes');
  });

  rows('photos').forEach((p, i) => {
    if (!p || typeof p !== 'object') return add('photos', i, 'not_object');
    if (!isValidId(p.id)) add('photos', i, 'invalid_id');
    if (!isValidId(p.symptomId)) add('photos', i, 'invalid_symptom_id');
    if (!isValidISODate(p.takenAt)) add('photos', i, 'invalid_date');
    if (!isBlob(p.blob)) add('photos', i, 'not_image');
    if (p.note != null && !isStr(p.note, 500)) add('photos', i, 'invalid_note');
  });

  rows('treatments').forEach((x, i) => {
    if (!x || typeof x !== 'object') return add('treatments', i, 'not_object');
    if (!isValidId(x.id)) add('treatments', i, 'invalid_id');
    if (!isValidId(x.pigId)) add('treatments', i, 'invalid_pig_id');
    if (x.symptomId != null && !isValidId(x.symptomId)) add('treatments', i, 'invalid_symptom_id');
    if (!isStr(x.name, TREATMENT_LIMITS.name) || !x.name.trim()) add('treatments', i, 'missing_name');
    if (x.dose != null && !isStr(x.dose, TREATMENT_LIMITS.dose)) add('treatments', i, 'invalid_dose');
    if (x.form != null && !isStr(x.form, TREATMENT_LIMITS.form)) add('treatments', i, 'invalid_form');
    if (x.frequency != null && !isStr(x.frequency, TREATMENT_LIMITS.frequency)) add('treatments', i, 'invalid_frequency');
    if (x.perDay != null && (!Number.isInteger(x.perDay) || x.perDay < 1 || x.perDay > 24)) add('treatments', i, 'invalid_per_day');
    if (!isValidISODate(x.startDate)) add('treatments', i, 'invalid_start_date');
    if (x.endDate != null && !isValidISODate(x.endDate)) add('treatments', i, 'invalid_date');
    if (x.durationDays != null && (!Number.isInteger(x.durationDays) || x.durationDays < 1 || x.durationDays > 3650)) add('treatments', i, 'invalid_duration');
    if (!TREATMENT_STATUSES.includes(x.status)) add('treatments', i, 'invalid_status');
    if (x.notes != null && !isStr(x.notes, TREATMENT_LIMITS.notes)) add('treatments', i, 'invalid_notes');
    if (x.taskId != null && !isValidId(x.taskId)) add('treatments', i, 'invalid_task_id');
    if (x.remind != null && typeof x.remind !== 'boolean') add('treatments', i, 'invalid_remind');
    if (x.createdAt != null && !isStamp(x.createdAt)) add('treatments', i, 'invalid_created_at');
    if (x.doses != null) {
      if (!Array.isArray(x.doses) || x.doses.length > MAX_DOSES) add('treatments', i, 'invalid_doses');
      else if (x.doses.some((d) => !d || !isValidISODate(d.date) || typeof d.at !== 'string')) add('treatments', i, 'invalid_doses');
    }
  });

  rows('visits').forEach((v, i) => {
    if (!v || typeof v !== 'object') return add('visits', i, 'not_object');
    if (!isValidId(v.id)) add('visits', i, 'invalid_id');
    if (!isValidId(v.pigId)) add('visits', i, 'invalid_pig_id');
    if (!isValidISODate(v.date)) add('visits', i, 'invalid_date');
    if (!isStr(v.reason, 200) || !v.reason.trim()) add('visits', i, 'missing_reason');
    if (v.symptomId != null && !isValidId(v.symptomId)) add('visits', i, 'invalid_symptom_id');
    if (v.cost != null && !isNum(v.cost)) add('visits', i, 'invalid_cost');
    if (v.invoice != null && !isBlob(v.invoice)) add('visits', i, 'not_image');
    if (v.createdAt != null && !isStamp(v.createdAt)) add('visits', i, 'invalid_created_at');
  });

  rows('appointments').forEach((a, i) => {
    if (!a || typeof a !== 'object') return add('appointments', i, 'not_object');
    if (!isValidId(a.id)) add('appointments', i, 'invalid_id');
    if (!isValidId(a.pigId)) add('appointments', i, 'invalid_pig_id');
    if (!isStr(a.title, APPOINTMENT_LIMITS.title) || !a.title.trim()) add('appointments', i, 'missing_title');
    if (!APPOINTMENT_STATUSES.includes(a.status)) add('appointments', i, 'invalid_status');
    if (a.date != null && !isValidISODate(a.date)) add('appointments', i, 'invalid_date');
    if (a.time != null && !isValidTime(a.time)) add('appointments', i, 'invalid_time');
    if (a.place != null && !isStr(a.place, APPOINTMENT_LIMITS.place)) add('appointments', i, 'invalid_place');
    if (a.notes != null && !isStr(a.notes, APPOINTMENT_LIMITS.notes)) add('appointments', i, 'invalid_notes');
    if (a.concernId != null && !isValidId(a.concernId)) add('appointments', i, 'invalid_concern_id');
    if (a.visitId != null && !isValidId(a.visitId)) add('appointments', i, 'invalid_visit_id');
    if (a.createdAt != null && !isStamp(a.createdAt)) add('appointments', i, 'invalid_created_at');
    if (a.doneAt != null && !isStamp(a.doneAt)) add('appointments', i, 'invalid_created_at');
  });

  /* Last: ids must be unique per store, or `put` silently overwrites. */
  for (const name of BACKUP_STORES) {
    const seen = new Set();
    rows(name).forEach((row, i) => {
      if (!row || typeof row !== 'object') return;
      if (seen.has(row.id)) add(name, i, 'duplicate_id');
      else seen.add(row.id);
    });
  }

  return errors;
}