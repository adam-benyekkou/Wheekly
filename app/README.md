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
  scroll jump. A per-pig task shared by several pigs is folded into **one line**
  (« Vitamin C · Choupi, Pico, Mochi ») with the **most pressing** status, a **Done for all** button
  that logs every pig still due (one Undo in the toast removes the whole batch) and a chevron that
  unfolds the individual ticks. Household tasks and single-pig tasks stay plain rows. The `⋯` menu
  offers **done on another date**, **skip this time** and **undo last**.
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
  import is **all-or-nothing** and validated before anything is written. The export records its
  date, and the Today screen nudges you after 14 days without one.
- **Appearance** — five soft palettes (Cream & rose, Sage, Lavender, Apricot, Dusk), a custom accent
  colour, and follow-system light/dark. The choice is applied before the first paint and travels in
  backups.
- **Currency** — EUR by default on French browsers, USD otherwise; EUR/USD/GBP/CHF/CAD for vet costs
  and the PDF. Dates do not change.
- **Updates** — when a new service worker takes over, a quiet *Update available — reload* banner
  appears instead of silently mixing two versions.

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
│   ├── palettes.js       palette table + WCAG colour maths (plain script, runs before paint)
│   ├── theme-boot.js     applies the saved theme before the first paint; follows the OS
│   ├── theme.js          theme API for the UI (get/set/apply, custom accent)
│   ├── prefs.js          small local preferences (currency)
│   ├── model.js          pure functions: dates, due dates, labels, grouping, migration, validation, alerts
│   ├── version.js        APP_VERSION shown in Settings (suffix == CACHE_VERSION, tested)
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

## UI components (what to reuse)

- **Care row** — `.care-row` holds three things: `.care-main` (the whole left side, opens the task
  sheet, chevron on the right), `.check-btn` (an empty 48 px circle that fills and shows the tick on
  tap, `aria-label="Mark <task> done today"`) and `.more-btn` (the `⋯` menu).
- **Care group** — `.care-block[data-group-block]` > `.care-group-row` (name, pig names, aggregate
  amber status, `Done for all`, chevron with `aria-expanded`) + `.care-children[hidden]` with the
  individual `.care-row`s. `refreshCare(taskId)` rebuilds the block in place.
- **Page head** — `.page-head` (h1 + one short line) with an optional `.icon-btn.add-btn` for a
  discreet “new” action. No eyebrow/overline anywhere.
- **Log row** — `.log-item-btn` makes a whole weigh-in or vet visit row a button that opens its edit
  sheet (the sheet owns Delete + confirmation); a trailing chevron is the affordance.
- **Palette card** — `.palette-card` with `.palette-preview` (three swatches labelled Background /
  Surface / Accent) and `.palette-check`, shown only on `[aria-pressed="true"]`.
- **Tab bar** — flat `.tabbar`, no raised button; `.active` paints a soft `--accent-soft` pill behind
  the icon, `.tab-disabled` dims Weigh/Care before the first pig (`aria-disabled="true"`, tap opens
  the add-pig sheet).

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

**One counter** — `todoCount(rows)` in `model.js` is the only definition of “to do now”: live
(not archived), not paused, overdue or due today. The Care tab badge and the “To do now” counter on
Today both call it. Weigh-ins due are listed separately on Today and never inflate the Care badge;
with no pigs at all the badge stays hidden and the Weigh/Care tabs are disabled.

**Grouping** — `groupCareRows(rows)` folds the per-pig rows of one task into a single group
(aggregate state = the most late pig, `due` = the pigs still due). Paused and archived tasks are
never folded, so pausing one task cannot hide another. Pure and unit tested.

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

## Themes and contrast

Every colour in `app.css` comes from a palette token (`--bg`, `--surface`, `--text`,
`--text-soft`, `--accent`, `--accent-soft`, `--ok`, `--warn`, `--danger`, …). No component
paints with a hard-coded hex; a unit test fails the build if one appears outside `:root` and the
palette previews.

- `js/palettes.js` holds the palettes and the colour maths (`contrast`, `mix`, `ensureContrast`).
  It is a plain script so `theme-boot.js` can apply it before the first paint without an inline
  script (the CSP has no `unsafe-inline` for scripts).
- `js/theme-boot.js` reads `localStorage.wheekly.theme`, resolves `system` through
  `prefers-color-scheme`, writes the CSS variables on `<html>` and updates `<meta name="theme-color">`.
- `js/theme.js` is the post-boot API; More → Appearance calls it.
- A custom accent keeps its hue but is darkened/lightened until it reaches 4.5:1 on the current
  background, and its soft tint and ink text are derived from it, so a very pale yellow is still
  readable.

### Adding a palette

1. Add an entry to `PALETTES` in `js/palettes.js` with **every** token in `TOKENS` (including
   `borderStrong` for control outlines and `shadow`/`overlay` as `r, g, b` strings).
2. Add its id to `PALETTE_IDS` in `js/theme.js` and a label in `PALETTE_META` in
   `js/views/settings.js`.
3. Add three preview swatches (`.pv-<id> i`) in `app.css` — background, surface, accent.
4. Run `node --test`: `tests/contrast.test.mjs` checks every text/background pair on every palette
   at 4.5:1 (3:1 for control outlines) and will name any pair that fails.

## Tests

```bash
cd app
node --test          # or: npm test
```

64 tests, no browser needed:

- `tests/model.test.mjs` — due dates (day / week / month, month ends, pause, startDate, no log),
  DST-safe day differences, v1 → v2 migration, the weight alert (single reading, same-day pair,
  > 14 day window, % vs grams), the 10 % weigh-in guard, `todoCount` and `groupCareRows`
  (1 pig, several pigs, some late and some ahead, paused, archived, mixed scope).
- `tests/validation.test.mjs` — id validation and the shape of an imported snapshot (including
  that `pigIds` is a real array).
- `tests/contrast.test.mjs` — WCAG contrast for all five palettes and seven custom accents on light
  and dark (text 4.5:1, UI 3:1), plus the amber “late” pill (warn ink on warn soft) in every palette.
- `tests/theme.test.mjs` — no hard-coded colours in `app.css`, base 16 px / secondary ≥ 13 px /
  tab labels ≥ 12 px, theme boot order, service-worker precache list.
- `tests/version.test.mjs` — `APP_VERSION` equals the `CACHE_VERSION` suffix in `sw.js`.
- `tests/currency.test.mjs` — EUR default for French locales, currency formatting and fallback.
- `tests/sizing.test.mjs` — body 16 px, secondary ≥ 13.5 px, primary buttons 52–56 px, all touch
  targets ≥ 48 px (check circles, Done for all, restore link, pig buttons), list rows ≥ 64 px,
  flat tab bar ≤ 64 px with an accent pill and a dimmed disabled state, 20 px gutter, safe areas.

Browser flows (create/edit/delete, weigh with Undo, care tick without scroll jump, dossiers,
backup round-trip, offline reload) are checked manually in Chromium with Android emulation.

## Mobile sizing

The reference is a small Android phone, not a desktop window: 360×800 and 412×915 CSS px, DPR 2.75–3,
touch emulation on, Android Chrome user agent.

- Body 16 px; secondary text 14 px; tab labels 12.8 px; chart labels 12 px.
- Side gutter 20 px (`main`), section rhythm 26 px, list rows 84–90 px for care and 64 px minimum
  for history rows.
- Primary buttons 52 px (54 px full-width), icon buttons 48 px, check buttons 48 px, a flat tab bar
  60 px plus `env(safe-area-inset-bottom)`. On the weigh screen the three pig buttons (96 px) sit
  **above** the number field; at a 400 px visual viewport (keyboard open) all three and the field
  stay visible, and the page scrolls if a fourth pig is added.
- `viewport-fit=cover`, `-webkit-text-size-adjust:100%` and `env(safe-area-inset-top/bottom)` are
  reserved, so a notched phone does not clip the header or the tab bar.
- Android text scaling is simulated by raising the root font size to 112.5 %, 125 % and 150 %;
  layouts must keep zero horizontal overflow and no clipped controls (checked manually, since it
  depends on a real font stack).

When changing type or controls, run `node --test` — `tests/sizing.test.mjs` fails on a shrunken
target or body size.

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
