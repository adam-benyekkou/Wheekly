# Fonts in this preview

All families here are licensed under the **SIL Open Font License 1.1** and are
self-hosted as latin-subset variable `woff2` files, downloaded from the Google
Fonts CDN on 30/11/2026. They are preview assets for `directions/*.html`;
nothing in `app/` loads them yet.

## Direction B — round candidates

| File | Family | Axes | Source | Size |
|---|---|---|---|---|
| `nunito-var.woff2` | Nunito | wght 400–900 (monospaced figures by default) | https://fonts.google.com/specimen/Nunito | 38.2 Ko |
| `quicksand-var.woff2` | Quicksand | wght 400–700 (no `tnum`) | https://fonts.google.com/specimen/Quicksand | 27.6 Ko |
| `figtree-var.woff2` | Figtree | wght 400–900 (`tnum`) | https://fonts.google.com/specimen/Figtree | 19.7 Ko |

`nunito-var.woff2` is the same release and the same latin subset as
`app/fonts/nunito-latin.woff2`; it is copied here so the preview never reaches
outside its own directory. Quicksand stops at 700 and its digits are
proportional with no tabular feature — grams shift while typing — which is why
it is a candidate and not the recommendation.

## Directions A and C

| File | Family | Axes | Source | Size |
|---|---|---|---|---|
| `fraunces-var.woff2` | Fraunces | opsz 9–144, wght 300–700 | https://fonts.google.com/specimen/Fraunces | 65.7 Ko |

Nunito is **not** duplicated for A: `conservative.html` reads the app's file.

Newsreader and Hanken Grotesk were the previous Direction B pair (129 Ko +
34 Ko). `strong-fit.html` no longer references them and the two files were
removed on 30/11/2026; `divergent.html` and `conservative.html` never used them.

If a direction is chosen, only its files move into `app/fonts/`, are added to the
`ASSETS` list in `app/sw.js`, and get an entry in the offline cache. Licence text:
https://openfontlicense.org / the `OFL.txt` published with each family.
