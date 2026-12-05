/* Wheekly — ics.js
   Calendar export, pure and testable without a DOM.

   The file is an RFC 5545 VCALENDAR with all-day events. It is a one-way
   reminder: Google Calendar imports it, but nothing ever writes back. Events
   start on the real next due date computed by model.js, and every UID is
   derived from the record id, so importing the same export twice replaces the
   events instead of duplicating them.

   Recurring series:
     - day   → FREQ=DAILY;INTERVAL=n
     - week  → FREQ=WEEKLY;INTERVAL=n
     - month → FREQ=MONTHLY;INTERVAL=n, same day of month. Days 29–31 do not
       exist in every month, so the rule uses BYMONTHDAY=-1 for them: the series
       lands on the last day of shorter months (a documented limitation, the
       same clamp model.addMonths applies in the app).
   No COUNT: a series stops at a linked treatment's end, or one year out.
   Birthdays are the one long series (ten years), because an annual date that
   stops after one year would be a broken reminder. */
import {
  addDays, addMonths, computeCareRows, isValidISODate, isValidTime, taskEvery, taskTitle,
  todayISO, treatmentEnd, treatmentStatus, treatmentFrequency, everyLabel,
} from './model.js';
import { t, getLocale } from './i18n/index.js';

export const PRODID = '-//Wheekly//Wheekly calendar//EN';
export const CALENDAR_MIME = 'text/calendar;charset=utf-8';

const encoder = new TextEncoder();

/** RFC 5545 TEXT escaping: backslash, semicolon, comma, then line breaks. */
export function escapeText(value) {
  return String(value == null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Fold one content line at 75 octets, never inside a UTF-8 character.
 * Iterating the string yields code points, so an emoji or an accented letter
 * is kept whole; continuation lines start with one space and stay ≤ 75 octets
 * including it.
 */
export function foldLine(line) {
  const text = String(line);
  if (encoder.encode(text).length <= 75) return text;
  let out = '';
  let chunk = '';
  let size = 0;
  let limit = 75;
  for (const char of text) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > limit) {
      out += chunk + '\r\n ';
      chunk = char;
      size = bytes;
      limit = 74; /* continuation line: one octet is the leading space */
    } else {
      chunk += char;
      size += bytes;
    }
  }
  return out + chunk;
}

/** YYYY-MM-DD → YYYYMMDD, the DATE value type. */
export function icsDate(iso) {
  return String(iso || '').replace(/-/g, '');
}

/** UTC timestamp for DTSTAMP: YYYYMMDDTHHMMSSZ. */
export function icsStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
    + `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

export function calendarFileName(today = '', lang = getLocale()) {
  const prefix = lang === 'fr' ? 'wheekly-calendrier' : 'wheekly-calendar';
  return `${prefix}-${today || 'export'}.ics`;
}

const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY' };

/** RRULE line for a care frequency, bounded by `until` (YYYY-MM-DD). */
export function rruleFor(every, startISO, untilISO) {
  const n = Math.max(1, Math.min(365, Number(every && every.n) || 1));
  const unit = FREQ[every && every.unit] ? every.unit : 'day';
  let rule = `FREQ=${FREQ[unit]}`;
  if (n > 1) rule += `;INTERVAL=${n}`;
  if (unit === 'month' && Number(String(startISO).slice(8, 10)) >= 29) rule += ';BYMONTHDAY=-1';
  if (isValidISODate(untilISO)) rule += `;UNTIL=${icsDate(untilISO)}`;
  return rule;
}

/** One year out, or the linked treatment's end, whichever is earlier. */
function seriesUntil(task, startISO, treatments = []) {
  const linked = task && task.treatmentId
    ? (treatments || []).find((x) => x && x.id === task.treatmentId)
    : null;
  const end = linked ? treatmentEnd(linked) : null;
  if (isValidISODate(end) && end >= startISO) return end;
  return addMonths(startISO, 12);
}

function pigNamesForTask(task, rows) {
  if (!task || task.scope === 'household') return [];
  const names = [];
  for (const row of rows || []) {
    if (row.pigName && !names.includes(row.pigName)) names.push(row.pigName);
  }
  return names;
}

/**
 * Care series: one VEVENT per live, unpaused, unarchived task. Its start is
 * the earliest real next due date across that task's Chons; an anchored past
 * firstDue shows from today, not in the past.
 */
export function careEvents({ tasks = [], logs = [], pigs = [], treatments = [], today = todayISO(), alarm = true } = {}) {
  const rows = computeCareRows({ tasks, pigs, logs, today });
  const byTask = new Map();
  for (const row of rows) {
    if (!row.task || row.task.paused) continue;
    if (!byTask.has(row.task.id)) byTask.set(row.task.id, []);
    byTask.get(row.task.id).push(row);
  }
  const events = [];
  for (const [taskId, taskRows] of byTask) {
    const task = taskRows[0].task;
    let start = taskRows.map((r) => r.due).sort()[0] || today;
    if (start < today) start = today;
    const names = pigNamesForTask(task, taskRows);
    const title = taskTitle(task);
    const summary = names.length ? `${title} · ${names.join(', ')}` : title;
    events.push({
      uid: `care-${taskId}@wheekly.app`,
      start,
      end: start,
      summary,
      description: everyLabel(taskEvery(task)),
      alarm: !!alarm,
      rrule: rruleFor(taskEvery(task), start, seriesUntil(task, start, treatments)),
    });
  }
  return events;
}

function treatmentParts(treatment) {
  return [String(treatment.dose || '').trim(), treatmentFrequency(treatment)].filter(Boolean);
}

/** A running treatment with a known end: one event covering its whole span. */
export function treatmentEvents({ treatments = [], pigs = [], symptoms = [], today = todayISO(), alarm = true } = {}) {
  const events = [];
  for (const treatment of treatments || []) {
    if (!treatment || treatmentStatus(treatment, today) !== 'active') continue;
    const end = treatmentEnd(treatment);
    const start = treatment.startDate;
    if (!isValidISODate(start) || !isValidISODate(end) || end < start) continue;
    const pig = (pigs || []).find((p) => p && p.id === treatment.pigId);
    const concern = treatment.symptomId
      ? (symptoms || []).find((s) => s && s.id === treatment.symptomId)
      : null;
    const head = t('calendar.treatment_title', { name: treatment.name });
    const detail = treatmentParts(treatment).join(' · ');
    const description = [
      pig ? t('calendar.pig_line', { name: pig.name }) : '',
      concern ? t('calendar.concern_line', { title: concern.title }) : '',
    ].filter(Boolean).join('\n');
    events.push({
      uid: `treatment-${treatment.id}@wheekly.app`,
      start,
      end,
      summary: detail ? `${head} · ${detail}` : head,
      description,
      alarm: !!alarm,
      rrule: null,
    });
  }
  return events;
}

/** One yearly event per Chon whose birth date is actually known. */
export function birthdayEvents({ pigs = [], today = todayISO(), alarm = true } = {}) {
  const year = Number(String(today || '').slice(0, 4)) || new Date().getFullYear();
  const events = [];
  for (const pig of pigs || []) {
    if (!pig || !isValidISODate(pig.birthdate)) continue;
    const monthDay = String(pig.birthdate).slice(5);
    let start = `${year}-${monthDay}`;
    if (!isValidISODate(start)) {
      /* 29 February in a common year: the series starts on 28 February. */
      start = `${year}-02-28`;
    }
    if (start < today) start = addMonths(start, 12);
    events.push({
      uid: `birthday-${pig.id}@wheekly.app`,
      start,
      end: start,
      summary: t('calendar.birthday_title', { name: pig.name }),
      description: '',
      alarm: !!alarm,
      rrule: `FREQ=YEARLY;UNTIL=${icsDate(addMonths(start, 120))}`,
    });
  }
  return events;
}

/**
 * Vet appointments: only the ones that are still upcoming and have a real
 * date. A time, when known, makes a one-hour timed event in floating local
 * time (no TZID: the calendar app uses the phone's own zone). An undated
 * "à prendre" row cannot be exported — there is no day to write.
 */
export function appointmentEvents({ appointments = [], pigs = [], symptoms = [], today = todayISO(), alarm = true } = {}) {
  const events = [];
  for (const appointment of appointments || []) {
    if (!appointment || appointment.status !== 'open') continue;
    if (!isValidISODate(appointment.date) || appointment.date < today) continue;
    const pig = (pigs || []).find((p) => p && p.id === appointment.pigId);
    const concern = appointment.concernId
      ? (symptoms || []).find((s) => s && s.id === appointment.concernId)
      : null;
    const summary = pig
      ? t('calendar.appointment_title', { title: appointment.title }) + ' · ' + pig.name
      : t('calendar.appointment_title', { title: appointment.title });
    const description = [
      pig ? t('calendar.pig_line', { name: pig.name }) : '',
      appointment.place || '',
      concern ? t('calendar.concern_line', { title: concern.title }) : '',
    ].filter(Boolean).join('\n');
    events.push({
      uid: `appointment-${appointment.id}@wheekly.app`,
      start: appointment.date,
      end: appointment.date,
      time: isValidTime(appointment.time) ? appointment.time : null,
      summary,
      description,
      alarm: !!alarm,
      rrule: null,
    });
  }
  return events;
}

/** Every exportable event, filtered by the Settings checkboxes. */
export function calendarEvents({
  tasks = [], logs = [], pigs = [], treatments = [], symptoms = [], appointments = [], today = todayISO(),
  include = {}, alarm = true,
} = {}) {
  const on = { care: true, treatments: true, birthdays: true, appointments: true, ...include };
  const events = [];
  if (on.care) events.push(...careEvents({ tasks, logs, pigs, treatments, today, alarm }));
  if (on.treatments) events.push(...treatmentEvents({ treatments, pigs, symptoms, today, alarm }));
  if (on.birthdays) events.push(...birthdayEvents({ pigs, today, alarm }));
  if (on.appointments) events.push(...appointmentEvents({ appointments, pigs, symptoms, today, alarm }));
  return events.sort((a, b) => String(a.start).localeCompare(String(b.start)) || a.uid.localeCompare(b.uid));
}

/** The single event behind one care task, or null when it has nothing to say. */
export function taskCalendarEvent({ task, logs = [], pigs = [], treatments = [], today = todayISO(), alarm = true } = {}) {
  if (!task || task.archivedAt || task.paused) return null;
  const events = careEvents({ tasks: [task], logs, pigs, treatments, today, alarm });
  return events[0] || null;
}

/** The single event behind one treatment, or null when it has no end date. */
export function treatmentCalendarEvent({ treatment, pig, concern, today = todayISO(), alarm = true } = {}) {
  const events = treatmentEvents({
    treatments: treatment ? [treatment] : [], pigs: pig ? [pig] : [],
    symptoms: concern ? [concern] : [], today, alarm,
  });
  return events[0] || null;
}

/** One-hour span for a timed appointment, without crossing midnight. */
export function endClock(time) {
  if (!isValidTime(time)) return '';
  const [h, m] = String(time).split(':').map(Number);
  if (h >= 23) return '23:59';
  return `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Local (floating) DATE-TIME: no Z, no TZID — the phone's own zone. */
export function icsDateTime(iso, time) {
  return `${icsDate(iso)}T${String(time).replace(':', '')}00`;
}

/** The single event behind one appointment, or null when it has no date. */
export function appointmentCalendarEvent({ appointment, pig, concern, today = todayISO(), alarm = true } = {}) {
  const events = appointmentEvents({
    appointments: appointment ? [appointment] : [], pigs: pig ? [pig] : [],
    symptoms: concern ? [concern] : [], today, alarm,
  });
  return events[0] || null;
}

function vevent(event, alarm) {
  const timed = !!event.time;
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${icsStamp(event.stamp || new Date())}`,
    timed ? `DTSTART:${icsDateTime(event.start, event.time)}` : `DTSTART;VALUE=DATE:${icsDate(event.start)}`,
    timed ? `DTEND:${icsDateTime(event.end || event.start, endClock(event.time))}` : `DTEND;VALUE=DATE:${icsDate(addDays(event.end || event.start, 1))}`,
    `SUMMARY:${escapeText(event.summary)}`,
  ];
  if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
  if (event.rrule) lines.push(`RRULE:${event.rrule}`);
  if (event.alarm !== false && alarm !== false) {
    /* All-day rows ring at 9 am; a timed appointment one hour before.
       RFC 5545 §3.8.6.3: for a DATE start, a relative trigger counts from
       midnight *in the reader's own timezone*. `PT9H` therefore means 9 am
       local everywhere — same hour in Paris, London or New York, and on both
       sides of a daylight-saving change. A fixed `...T080000Z` was 10 am in
       Paris all summer; Google Calendar reads this relative form as 9 am on
       the event's own day, which is exactly what the sheet promises. */
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(event.summary)}`,
      timed ? 'TRIGGER:-PT1H' : 'TRIGGER;RELATED=START:PT9H', 'END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}

/**
 * Full VCALENDAR text. CRLF everywhere, folded at 75 octets, no trailing
 * blank line. `now` keeps DTSTAMP deterministic in tests.
 */
export function buildICS(events = [], { now = new Date(), alarm = true } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const event of events) {
    for (const line of vevent({ ...event, stamp: now }, alarm)) lines.push(line);
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Number the toast reports: one VEVENT, one exported event. */
export function countEvents(events = []) {
  return (events || []).length;
}

/** Blob helper: the browser download/share path uses text/calendar. */
export function calendarBlob(text) {
  return new Blob([text], { type: 'text/calendar;charset=utf-8' });
}
