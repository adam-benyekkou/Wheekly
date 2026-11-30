# Fonts in this preview

All three families are licensed under the **SIL Open Font License 1.1** and are
self-hosted here as latin-subset `woff2` files, downloaded from the Google Fonts
CDN on 30/11/2026. They are preview assets for `directions/*.html`; nothing in
`app/` loads them yet.

| File | Family | Axes | Source | Size |
|---|---|---|---|---|
| `fraunces-var.woff2` | Fraunces | opsz 9–144, wght 300–700 | https://fonts.google.com/specimen/Fraunces | 66 Ko |
| `hanken-grotesk-var.woff2` | Hanken Grotesk | wght 300–800 | https://fonts.google.com/specimen/Hanken+Grotesk | 34 Ko |
| `newsreader-var.woff2` | Newsreader | opsz 6–72, wght 300–700 | https://fonts.google.com/specimen/Newsreader | 129 Ko |

Nunito is **not** copied here: the previews read `app/fonts/nunito-latin.woff2`,
the file the app already ships.

If a direction is chosen, only its files move into `app/fonts/`, are added to the
`ASSETS` list in `app/sw.js`, and get an entry in the offline cache. Licence text:
https://openfontlicense.org / the `OFL.txt` published with each family.
