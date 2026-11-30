# Wheekly — app

The working PWA lives at **https://adam-benyekkou.github.io/Wheekly/app/**.
The marketing page stays at **https://adam-benyekkou.github.io/Wheekly/**.

A quiet, local-first care log for guinea pigs. No build step, no framework, no account:
open it once and it keeps working offline.

## What it does

- **Pigs** — add a pig with a name, an optional profile photo (a compressed JPEG `Blob` in
  IndexedDB), birthday and notes. Every field can be edited later, and deleting a pig lists exactly
  what goes with it (weigh-ins, visits, symptom dossiers, photos, care check-ins) before removing
  it and its id from every care task.
- **Weigh-ins** — grams only, herd flow: type the number, tap *who it was*. A toast offers **Undo**
  for five seconds. If the number is more than **10 %** away from the last weigh-in, a guard asks
  « That's X % off <pig>'s last weigh-in — check the scale. Save anyway? ». Each entry in a pig's
  history can be edited or deleted.
- **Gentle weight alert** — documented, bounded rule (see below): the app compares the latest
  weigh-in with the most recent one **7 to 14 days older**, and only fires when the drop is
  **≥ 85 g OR ≥ 7 %** of the reference weight. Two readings from the same day can never fire, and a
  single isolated weigh-in never fires.
- **Care** — every task has a name, an icon, a frequency (`n` + day/week/month), a scope
  (**chosen pigs** or **household**), a **start date** and a pause flag. Tap a task to open its
  sheet: edit, pick several pigs with chips, pause/resume, archive/unarchive, delete (with the
  choice to keep or drop its history). The tick marks *today* and updates the row in place — no
  scroll jump. The `⋯` menu offers **done on another date**, **skip this time** and **undo last**.
  Three defaults are seeded on first run: vitamin C (daily, per pig), nail trim (every 4 weeks, per
  pig), cage clean (weekly, household). No push notifications by design.
- **Symptom dossiers** — one dossier per thing you noticed (title, status open/resolved, start
  date), with **dated photo check-ins** added over time (photo + date + short note). The dossier
  compares **Day 0 vs the latest check-in** and states the real number of days between them. Any
  check-in can be deleted, the dossier can be resolved/reopened or deleted.
- **Vet & costs** — visits with date, reason, treatment, cost and an optional invoice photo; each
  visit can be edited or deleted. The pig page totals the costs and exports a **PDF history**
  (profile, weights, care log, symptom dossiers, visits, total).
- **Backup** — one JSON file with photos inside, v2 (and v1 backups are migrated on import). The
  import is **all-or-nothing** and validated before anything is written.

## Architecture

```
app/
├── index.html            single document, hash router, bottom tab bar, CSP in a meta tag
├── app.css               all styles, mobile-first, palette shared with the landing page
├── sw.js                 service worker: precaches every module + the local jsPDF
├── manifest.webmanifest  installable PWA manifest
├── vendor/
│   └── jspdf.umd.min.js  jsPDF 2.5.1, bundled locally (no CDN at runtime)
├── js/
│   ├── model.js          pure functions: dates, due dates, labels, migration, validation, alerts
│   ├── db.js             IndexedDB schema (v2), transactions, derived reads
│   ├── backup.js         export / atomic validated import
│   ├── pdf.js            per-pig PDF (local jsPDF) + printable fallback
│   ├── ui.js             DOM helpers, icons, sheets, toast, image compression, error reporting
│   ├── forms.js          bottom-sheet markup (pig, task, symptom, check-in, weight, visit)
│   ├── actions.js        every write; views stay read-only
│   ├── main.js           boot, router, delegated events
│   └── views/            home, pigs, pig, weigh, care, photos, settings
├── tests/                node --test unit tests (model + backup validation)
├── fonts/nunito-latin.woff2   self-hosted Nunito (latin subset)
└── icons/                pig app icons (192 / 512 / maskable / apple-touch)
```

- **No build step.** The files in `app/` are served as-is; ES modules load directly.
- **Routing** is hash-based (`#/pig/:id`, `#/care`, `#/symptom/:id`, …), so GitHub Pages only has to
  serve static files.
- **`model.js` is pure** (no DOM, no IndexedDB) which is why due dates, migration, alerts and backup
  validation are unit tested.

## Data model (IndexedDB `wheekly`, version 2)

```
pig      { id, name, photo: Blob|null, birthdate, notes, createdAt }
weight   { id, pigId, grams, at, createdAt }
task     { id, name, icon, every:{n, unit:'day'|'week'|'month'},
           scope:'household'|'pigs', pigIds:[id…], startDate,
           paused, archivedAt, isDefault, createdAt }
log      { id, taskId, pigId|null, date, createdAt, skipped? }
symptom  { id, pigId, title, status:'open'|'resolved', startDate, date,
           resolvedAt, createdAt }          // a dossier
photo    { id, symptomId, takenAt, note, blob, createdAt }   // a dated check-in
visit    { id, pigId, date, reason, treatment, cost, invoice: Blob|null, createdAt }
```

**Due date rule** (`computeCareRows` in `model.js`): the next due date is the last log for that
(task, pig) plus the frequency; without a log it is the anchor — `max(task.startDate, pig
createdAt)` — so a task created today, or a pig added today, never invents a pile of overdue
reminders. Household tasks produce one row with `pigId = null`.

**v1 → v2 migration** runs inside `onupgradeneeded` (`db.js`) on the same pure code as a v1 backup
import: `everyDays` becomes `every {n,unit}` (28 → 4 weeks, 30 → 1 month), `scope:'pig'` becomes
`scope:'pigs'` with an explicit `pigIds` list, `startDate` comes from the oldest log (else the task
creation date), and a v1 symptom entry becomes a dossier with one check-in per photo dated
`takenAt`. `onversionchange` and `onblocked` are handled.

**Weight alert rule** (documented at the top of `weightDropAlert`): a drop is reported only when
there are at least two weigh-ins, the reference is **7–14 days** older than the latest one, and the
loss is **≥ 85 g or ≥ 7 %** of the reference weight. The percentage matters: 85 g is 19 % of a
450 g pig and 7 % of a 1.2 kg pig. It is a nudge to check with a vet, never a diagnosis.

## Backup and import

`exportBackup` walks every store and base64-encodes blobs. `importBackup`:

1. parses the JSON and checks it is a Wheekly backup;
2. decodes **every** record in memory (blobs, nested arrays);
3. migrates a v1 backup to v2;
4. validates ids (`/^[\w-]{8,64}$/`), dates, numbers, frequencies and image types
   (`image/jpeg|png|webp` only) — a hostile or damaged file is refused with a clear message and
   **nothing is written**;
5. writes all stores in **one** readwrite transaction: any failure aborts it, so the previous log
   stays intact.

## Security / privacy

- Everything is local: IndexedDB plus a service worker cache. No account, no server, no telemetry.
- A `Content-Security-Policy` meta tag restricts the app to `'self'` for scripts, images to
  `'self' blob: data:`, and allows inline styles (the templates use `style` attributes).
- jsPDF is bundled in `app/vendor/` and precached: no third-party script is ever fetched, and PDF
  export works offline.
- Imported ids are validated and every id is HTML-escaped before it reaches an attribute.

## Offline / PWA

`sw.js` precaches the shell (HTML, CSS, every module, jsPDF, manifest, font, icons) on install and
serves same-origin assets cache-first with a quiet background refresh. Navigations fall back to the
cached shell, so reloading with no connection opens the app with all your data, including PDF
export. Bump `CACHE_VERSION` in `sw.js` whenever a cached file changes.

## Tests

```bash
cd app
node --test          # or: npm test
```

Covers due dates (day / week / month, month ends, pause, startDate, no log), DST-safe day
differences, v1 → v2 migration, the weight alert (single reading, same-day pair, > 14 day window,
% vs grams), the 10 % weigh-in guard, id validation and the shape of an imported snapshot
(including that `pigIds` is a real array). The browser flows (edit/delete, dossiers, backup
round-trip, offline) are checked manually in Chromium at 390 px.

## Local development

Any static server works; the app assumes it is served from a folder (relative URLs):

```bash
cd wheekly
python3 -m http.server 8099
# http://127.0.0.1:8099/app/
```

Service workers need `localhost` or HTTPS.

## Scope guardrails

Wheekly records; it does not triage. There is no medical decision tree, no food table, no dosage
calculator and no diagnosis. The only health prompt is the gentle weight heads-up, worded to send
the owner to a vet rather than to a conclusion.
