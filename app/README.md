# Wheekly — app (MVP)

The working PWA lives at **https://adam-benyekkou.github.io/Wheekly/app/**.
The marketing page stays at **https://adam-benyekkou.github.io/Wheekly/**.

A quiet, local-first care log for guinea pigs. No build step, no framework, no account:
open it once and it keeps working offline.

## What it does

- **Pigs** — add any number of guinea pigs with a name, an optional profile photo (stored as a
  compressed JPEG `Blob` in IndexedDB), birthday and notes. Each pig gets its own page with photo,
  latest weight, appetite for history, care tasks, symptom photos and vet visits.
- **Weigh-ins** — grams only, with a herd-friendly series flow: put a pig on the scale, type the
  number, then tap *who it was*. The pig's page draws its last 8 weigh-ins as a small SVG trend line.
  There is no breed/ideal-weight target: the trend is the point.
- **Gentle weight alert** — if the latest weigh-in is at least **85 g lighter** than a weigh-in
  **7 or more days earlier**, the app shows a soft heads-up (« gentle heads-up — consider a check-in
  with your vet »). It never diagnoses, never tells you what to do beyond asking a vet.
- **Care** — reminders with a **scope**: one per pig, or one shared for the household. Three defaults
  are seeded on first run: vitamin C (daily, per pig), nail trim (every 4 weeks, per pig), cage clean
  (weekly, household). Custom tasks take a name, frequency and scope. The Care screen lists what is
  due and overdue, with a count badge on the tab. There are no push notifications by design.
- **Symptom timeline** — per-pig entries with a title, date and one or more photos. The timeline view
  builds a **Day 0 vs latest** side-by-side from the first and most recent photo, so a change is
  visible without guesswork.
- **Vet & costs** — visits with date, reason, treatment, cost and an optional invoice photo. The pig
  page totals the costs and can export a **PDF history** (profile, weights, care log, symptom entries,
  visits and total).

## Architecture

```
app/
├── index.html            single document, hash router, bottom tab bar
├── app.css               all styles, mobile-first, palette shared with the landing page
├── app.js                router + views + IndexedDB + charts + PDF (vanilla, ~1.4k lines)
├── sw.js                 service worker: precache app shell, runtime cache for the CDN
├── manifest.webmanifest  installable PWA manifest
├── fonts/nunito-latin.woff2   self-hosted Nunito (latin subset), so typography works offline
└── icons/                pig app icons (192 / 512 / maskable / apple-touch)
```

- **Routing** is hash-based (`#/pig/:id`, `#/care`, …), so every route works from `index.html`
  without server rewrites. GitHub Pages only has to serve static files.
- **Storage** is IndexedDB (`wheekly`, version 1) with one object store per entity:
  `pigs`, `weights`, `tasks`, `logs`, `symptoms`, `photos`, `visits`. Photos are real `Blob`s,
  downscaled to ≤1200 px JPEG before saving. Nothing leaves the device.
- **Backup** is a single JSON file: records are walked, blobs are base64-encoded, imported back into
  the same stores after a confirmation. It is the only way data moves between devices today.
- **Rendering** is plain template strings into `<main>`, with delegated click/submit handlers. No
  virtual DOM, no dependency graph.
- **Charts** are hand-written SVG: last 8 weigh-ins, smoothed path, area fill, first/last labels.

### Data ownership & limits

- Data is per-browser, per-device. Clearing site data deletes it; install the app and use
  **More → Export backup** for anything you would miss.
- Photos are compressed to keep IndexedDB small, not to be archival. There is no image editing.
- The chart shows the last 8 weigh-ins (older ones remain in the history list and PDF).
- The weight alert is deliberately conservative: it needs two weigh-ins at least 7 days apart and an
  85 g drop. It is a nudge, not a screening tool.
- **Google Drive sync is phase 2.** The MVP is deliberately local-only: no account, no server, no
  telemetry.

## Offline / PWA

`sw.js` precaches the shell (`index.html`, CSS, JS, manifest, font, icons) on install and serves
same-origin assets cache-first with a quiet background refresh. Navigations fall back to the cached
shell, so reloading with no connection still opens the app with all your data.

The app was tested by stopping the local server and reloading a controlled page: the Today screen,
pig pages and charts all render offline, and `document.fonts.check('16px Nunito')` stays true.

## PDF export: the choice

The spec allowed either a CDN copy of jsPDF cached by the service worker, or a printable fallback.
This implementation does **both**, in this order:

1. Load `jspdf.umd.min.js` from cdnjs (`2.5.1`) on first use. The service worker stores the request
   in `wheekly-runtime-v1`, so later exports — including fully offline ones — reuse the cached copy.
2. If the script cannot be fetched (first run while offline, CDN blocked), the app opens a
   print-formatted history page in a hidden iframe and calls `print()`. The PDF button never dead-ends.

This was verified end to end: a PDF was generated online, then the server was stopped and the export
was repeated from the service-worker cache.

## Browser support

Chromium, Firefox and Safari (iOS 16+) current versions. Requires IndexedDB, service workers and
`createImageBitmap` (with a canvas fallback). Add to Home Screen gives a standalone window.

## Local development

Any static server works; the app assumes it is served from a folder (relative URLs):

```bash
cd wheekly
python3 -m http.server 8099
# http://127.0.0.1:8099/app/
```

Service workers need `localhost` or HTTPS. When changing `app.css` / `app.js` / `index.html`, bump
`CACHE_VERSION` in `sw.js` so installed clients pick up the new shell.

## Scope guardrails

Wheekly records; it does not triage. There is no medical decision tree, no food table, no dosage
calculator and no diagnosis. The only health prompt is the gentle weight heads-up, worded to send the
owner to a vet rather than to a conclusion.
