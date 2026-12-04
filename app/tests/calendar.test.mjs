/* Wheekly — calendar export (RFC 5545)
   The .ics is a one-way reminder: it must parse, fold at 75 octets without
   splitting a character, escape text, keep a stable UID, and carry the real
   next due date from the care model. Checked here with a small independent
   RFC reader (unfold + property split), so a regression in the generator is
   not hidden by its own assumptions. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  escapeText, foldLine, buildICS, calendarEvents, careEvents, treatmentEvents,
  birthdayEvents, taskCalendarEvent, rruleFor, icsDate, icsStamp,
  calendarFileName, countEvents, PRODID,
} from '../js/ics.js';
import { addMonths, normalizeBackupSettings, normalizeCalendarPrefs } from '../js/model.js';
import { DICT } from '../js/i18n/dict.js';
import { setLocale, t } from '../js/i18n/index.js';

setLocale('fr');
const here = dirname(fileURLToPath(import.meta.url));

/* ---------------------------------------------------------------- */
/* a tiny independent reader: unfold, then split property/value      */
/* ---------------------------------------------------------------- */
function readICS(text) {
  assert.ok(text.endsWith('\r\n'), 'file ends with CRLF');
  assert.ok(!/(^|[^\r])\n/.test(text), 'every line break is CRLF');
  const physical = text.split('\r\n');
  assert.equal(physical.pop(), '', 'one final CRLF, no blank line');
  for (const line of physical) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line over 75 octets: ${line}`);
  }
  const lines = [];
  for (const line of physical) {
    if (line.startsWith(' ')) lines[lines.length - 1] += line.slice(1);
    else lines.push(line);
  }
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') { events.push(current); current = null; continue; }
    if (!current) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon);
    const value = line.slice(colon + 1);
    (current[key] = current[key] || []).push(value);
  }
  return { lines, events, text: lines.join('\r\n') };
}

const first = (event, key) => (event[key] || [])[0];

const pigs = [
  { id: 'pig-choupi', name: 'Choupi', birthdate: '2022-04-12' },
  { id: 'pig-ophelie', name: 'Ophélie', birthdate: '2024-02-29' },
  { id: 'pig-pico', name: 'Pico', birthdate: null },
];

test('a calendar is valid VCALENDAR with CRLF, PRODID, VERSION and CALSCALE', () => {
  const events = careEvents({
    tasks: [{ id: 'task-vitc', name: 'Vitamine C', scope: 'pigs', pigIds: ['pig-choupi'], startDate: '2026-03-01', firstDue: '2026-03-01', every: { n: 1, unit: 'day' } }],
    pigs, logs: [], today: '2026-03-01',
  });
  const text = buildICS(events, { now: new Date(Date.UTC(2026, 2, 1, 8, 30, 0)) });
  const parsed = readICS(text);
  assert.deepEqual(parsed.lines.slice(0, 5), [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
  ]);
  assert.equal(parsed.lines.at(-1), 'END:VCALENDAR');
  assert.equal(parsed.events.length, 1);
  assert.equal(first(parsed.events[0], 'DTSTAMP'), '20260301T083000Z');
  assert.equal(first(parsed.events[0], 'DTSTART;VALUE=DATE'), '20260301');
  assert.equal(first(parsed.events[0], 'DTEND;VALUE=DATE'), '20260302');
});

test('lines fold at 75 octets without cutting an accented or multi-byte character', () => {
  const summary = 'Œil qui coule · ' + 'é'.repeat(80);
  const text = buildICS([{
    uid: 'care-fold@wheekly.app', start: '2026-03-01', end: '2026-03-01',
    summary, description: 'Choupi, Pico; Œil qui coule', alarm: false,
  }], { now: new Date(Date.UTC(2026, 2, 1)) });
  const parsed = readICS(text);
  const unfolded = parsed.text;
  assert.ok(unfolded.includes(summary), 'the long summary survives unfolding');
  assert.ok(!/\uFFFD/.test(text), 'no replacement character from a broken UTF-8 cut');
  const physical = text.split('\r\n').filter(Boolean);
  assert.ok(physical.some((l) => l.startsWith(' ')), 'at least one continuation line');
  for (const line of physical) assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
});

test('TEXT escaping covers backslash, semicolon, comma and newlines', () => {
  assert.equal(escapeText('a,b;c\\d'), 'a\\,b\\;c\\\\d');
  assert.equal(escapeText('line 1\nline 2\r\nline 3'), 'line 1\\nline 2\\nline 3');
  const text = buildICS([{
    uid: 'x@wheekly.app', start: '2026-03-01', summary: 'Vitamine C, 2 fois; matin\\soir',
    description: 'Choupi\nPico', alarm: false,
  }], { now: new Date(Date.UTC(2026, 2, 1)) });
  const parsed = readICS(text);
  assert.equal(first(parsed.events[0], 'SUMMARY'), 'Vitamine C\\, 2 fois\\; matin\\\\soir');
  assert.equal(first(parsed.events[0], 'DESCRIPTION'), 'Choupi\\nPico');
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(text), 'no emoji is invented');
});

test('UIDs are stable across two exports; DTSTAMP may move', () => {
  const data = {
    tasks: [{ id: 'task-stable', name: 'Pesée', scope: 'pigs', pigIds: ['pig-choupi'], startDate: '2026-03-01', every: { n: 1, unit: 'week' } }],
    pigs, logs: [], today: '2026-03-01',
  };
  const a = buildICS(calendarEvents(data), { now: new Date(Date.UTC(2026, 2, 1, 8)) });
  const b = buildICS(calendarEvents(data), { now: new Date(Date.UTC(2026, 2, 2, 8)) });
  const ua = first(readICS(a).events[0], 'UID');
  const ub = first(readICS(b).events[0], 'UID');
  assert.equal(ua, 'care-task-stable@wheekly.app');
  assert.equal(ua, ub, 'the same record keeps the same UID so Google replaces it');
});

test('RRULE: daily, weekly and monthly intervals, with BYMONTHDAY=-1 from the 29th', () => {
  assert.match(rruleFor({ n: 2, unit: 'day' }, '2026-03-01', '2027-03-01'), /^FREQ=DAILY;INTERVAL=2;UNTIL=20270301$/);
  assert.match(rruleFor({ n: 3, unit: 'week' }, '2026-03-01', '2027-03-01'), /^FREQ=WEEKLY;INTERVAL=3;UNTIL=20270301$/);
  assert.match(rruleFor({ n: 1, unit: 'month' }, '2026-01-31', '2027-01-31'), /^FREQ=MONTHLY;BYMONTHDAY=-1;UNTIL=20270131$/);
  assert.match(rruleFor({ n: 1, unit: 'month' }, '2024-02-29', '2027-02-28'), /BYMONTHDAY=-1/);
  assert.match(rruleFor({ n: 1, unit: 'month' }, '2026-01-15', '2027-01-15'), /^FREQ=MONTHLY;UNTIL=20270115$/);
  assert.doesNotMatch(rruleFor({ n: 1, unit: 'month' }, '2026-01-15', '2027-01-15'), /COUNT=/);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28', 'the app clamps to the last day too');
});

test('an anchored care task with a past firstDue starts today, not in the past', () => {
  const task = {
    id: 'task-anchor', name: 'Vitamine C', scope: 'pigs', pigIds: ['pig-choupi'],
    startDate: '2019-01-01', firstDue: '2019-01-01', every: { n: 1, unit: 'day' },
  };
  const events = careEvents({ tasks: [task], pigs, logs: [], today: '2026-03-01' });
  assert.equal(events[0].start, '2026-03-01');
  assert.equal(events[0].uid, 'care-task-anchor@wheekly.app');
});

test('a shared care series names every Chon, accents included, and one series per task', () => {
  const task = {
    id: 'task-shared', name: 'Vitamine C', scope: 'pigs',
    pigIds: ['pig-choupi', 'pig-ophelie'], startDate: '2026-03-01', firstDue: '2026-03-01',
    every: { n: 10, unit: 'day' },
  };
  const events = careEvents({ tasks: [task], pigs, logs: [], today: '2026-03-01' });
  assert.equal(events.length, 1);
  assert.equal(events[0].summary, 'Vitamine C · Choupi, Ophélie');
  assert.match(events[0].rrule, /FREQ=DAILY;INTERVAL=10/);
});

test('a running treatment covers its whole span and names the Chon and the concern', () => {
  const treatment = {
    id: 'treat-antibio', pigId: 'pig-ophelie', symptomId: 'sym-eye', name: 'Antibiotique',
    dose: '0,5 ml', frequency: '2 fois par jour', startDate: '2026-02-01',
    endDate: '2026-02-10', status: 'active',
  };
  const events = treatmentEvents({
    treatments: [treatment], pigs, today: '2026-02-05',
    symptoms: [{ id: 'sym-eye', title: 'Œil qui coule' }],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].start, '2026-02-01');
  assert.equal(events[0].end, '2026-02-10');
  assert.equal(events[0].summary, 'Traitement\u202f: Antibiotique · 0,5 ml · 2 fois par jour');
  assert.match(events[0].description, /Chon\u202f: Ophélie/);
  assert.match(events[0].description, /Souci\u202f: Œil qui coule/);
  assert.equal(events[0].rrule, null, 'a span is not a recurring series');
  const parsed = readICS(buildICS(events, { now: new Date(Date.UTC(2026, 1, 5)) }));
  assert.equal(first(parsed.events[0], 'DTEND;VALUE=DATE'), '20260211', 'the end date is included');
});

test('birthdays are yearly, skip unknown dates, and stay on a real date', () => {
  const events = birthdayEvents({ pigs, today: '2026-03-01' });
  assert.equal(events.length, 2, 'Pico has no known birth date');
  const oph = events.find((e) => e.uid === 'birthday-pig-ophelie@wheekly.app');
  assert.ok(oph, 'Ophélie is exported');
  assert.equal(oph.start, '2027-02-28', '29 February in a common year lands on the 28th');
  assert.match(oph.rrule, /^FREQ=YEARLY;UNTIL=\d{8}$/);
  assert.match(oph.summary, /Anniversaire de Ophélie/);
  assert.deepEqual(birthdayEvents({ pigs: [{ id: 'p', name: 'X', birthdate: 'inconnue' }], today: '2026-03-01' }), []);
});

test('an empty log exports nothing, and the Settings button is disabled then', () => {
  assert.deepEqual(calendarEvents({ pigs: [], tasks: [], treatments: [], today: '2026-03-01' }), []);
  assert.equal(countEvents([]), 0);
  const settings = readFileSync(join(here, '..', 'js', 'views', 'settings.js'), 'utf8');
  assert.match(settings, /data-action="export-calendar" \$\{ready \? '' : 'disabled'\}/);
  assert.match(settings, /calendar\.empty/);
});

test('settings.calendar round-trips a backup and an old backup gains the defaults', () => {
  const prefs = normalizeCalendarPrefs({ care: false, treatments: true, birthdays: false, alarm: false });
  const clean = normalizeBackupSettings(JSON.parse(JSON.stringify({ calendar: prefs })));
  assert.deepEqual(clean.calendar, prefs);
  const old = normalizeBackupSettings({ theme: 'cream', lang: 'fr' });
  assert.equal(old.calendar, undefined, 'an old backup has no calendar block');
  /* Appointments joined the list in v4: every scope defaults to on. */
  assert.deepEqual(normalizeCalendarPrefs(undefined), { care: true, treatments: true, birthdays: true, appointments: true, alarm: true });
  assert.deepEqual(normalizeCalendarPrefs('broken'), { care: true, treatments: true, birthdays: true, appointments: true, alarm: true });
});

test('calendar keys exist in both languages and keep “Chon” capitalised', () => {
  for (const key of Object.keys(DICT.fr).filter((k) => k.startsWith('calendar.'))) {
    assert.ok(DICT.en[key] != null, `missing en:${key}`);
  }
  for (const [key, value] of Object.entries(DICT.fr)) {
    if (!key.startsWith('calendar.')) continue;
    const text = typeof value === 'string' ? value : Object.values(value).join(' ');
    assert.ok(!/\bchon\b/.test(text), `${key} lowercases Chon`);
    if (/Chon/.test(text)) assert.match(text, /Chon/);
  }
  assert.equal(t('calendar.toast', { n: 1 }), '1 événement exporté');
  assert.equal(t('calendar.toast', { n: 12 }), '12 événements exportés');
  assert.equal(t('calendar.add'), 'Ajouter au calendrier');
});

test('a single task exports one VEVENT with the same UID as the full export', () => {
  const task = {
    id: 'task-one', name: 'Pesée', scope: 'pigs', pigIds: ['pig-choupi'],
    startDate: '2026-03-01', every: { n: 1, unit: 'week' },
  };
  const event = taskCalendarEvent({ task, pigs, logs: [], today: '2026-03-01' });
  const full = careEvents({ tasks: [task], pigs, logs: [], today: '2026-03-01' })[0];
  assert.equal(event.uid, full.uid);
  const text = buildICS([event], { now: new Date(Date.UTC(2026, 2, 1)) });
  assert.equal(readICS(text).events.length, 1);
});

test('helpers expose the download name and date/stamp formats', () => {
  assert.equal(calendarFileName('2026-03-01'), 'wheekly-calendrier-2026-03-01.ics');
  assert.equal(icsDate('2026-03-01'), '20260301');
  assert.equal(icsStamp(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), '20260102T030405Z');
});
