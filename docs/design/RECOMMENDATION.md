# Recommandation — Phase A

## Décision : Direction B, « One Hand, One Thing »

Les trois directions répondent au brief. Une seule répond au problème réel.

- **A (Quiet Ledger)** corrige la grammaire sans changer la sensation : c'est une
  quatrième passe de finition. Adam a déjà validé trois passes de ce type ; rien ne dit
  que celle-ci serait vue.
- **C (Field Notes)** est la plus distinctive et la plus juste sur le ton « carnet ».
  Mais elle supprime les cartes, les icônes d'onglet et les pilules d'état : trois
  repères que l'app a mis trois passes à stabiliser. Sur une app qui marche, c'est un
  pari de refonte complète, avec un serif de 17 px en corps de texte.
- **B** change la **composition**, pas seulement la peinture : Today s'ouvre sur l'action
  suivante, les listes perdent leurs boîtes, le troupeau devient un rail, la pesée a un
  vrai bouton dans la zone du pouce. Elle garde les 5 palettes, les 28 tokens, les 5
  onglets et les routes. Elle apporte aussi ce qu'Adam réclame sans le formuler : un ramp
  typographique explicite (17 / 19 / 23 / 36 / 56), des cibles 48–60 px et un réglage de
  densité.

Score de slop de la direction B (même grille que l'audit) : **1 / 10** (seul le tell 7
subsiste sur l'état vide de l'app, pas dans les maquettes Today/Weigh/Pig). La direction A
reste à 3/10 (icône de carte, pastille d'état, cartes égales), C à 2/10 (aucun tell de
décor, mais un risque de lisibilité qui n'est pas un tell).

Ce qui est repris des autres directions :

- de **A** : la discipline « toute phrase ≥ 16 px », y compris les meta de ligne, et le
  bouton de sauvegarde explicite sur Weigh (A le fait déjà, B le rend sticky).
- de **C** : l'état écrit en mots plutôt qu'en pilule (Care, Today), et la suppression des
  barres latérales colorées.

Ce qu'on ne prend pas : le tab bar en mots seuls (C) — trop risqué en scan rapide à une
main ; le tout-carte (A) — c'est la cause du problème.

---

## Ce qui change concrètement dans l'app

### Transverse (`app/app.css`, `app/index.html`, `app/sw.js`)

| Changement | Détail | Fichiers |
|---|---|---|
| Primitives | ajouter `--fs-label/meta/body/title/h2/h1/num`, `--s1..--s10`, `--row`, `--pad`, `--gap`, `--r-sm/md/lg/xl`, `--tap` | `app.css` `:root` |
| Densité | `[data-density="comfortable"|"compact"]` : `--row 68→54`, `--pad 20→16`, `--gap 36→20`. **`--tap` reste 48, `--fs-body` reste 17.** | `app.css`, `prefs.js`, `theme-boot.js` |
| Typo | **Nunito seule** (`@font-face` existant, 38 Ko), `body` 17 px, `h1` 36 / 30 en compacte, chiffres tabulaires | `app.css`, `app/fonts/` |
| Polices | 2 woff2 ajoutés à `ASSETS` du SW, `CACHE_VERSION` bumpé, `APP_VERSION` aligné | `sw.js`, `js/version.js` |
| Palette | aucune 6ᵉ palette ; **Cream & rose reste le défaut**. Apricot sert de vitrine, pas d'imposition. | `palettes.js` inchangé |
| Nettoyage | supprimer `backdrop-filter` de `.tabbar` (inert), supprimer les 10 hex de `.pv-*` et `#fff` de `.thumb-date`, supprimer `border-left` de `.dossier-card` | `app.css` |
| Swatches | générer les 4 pastilles depuis `WHEEKLY_PALETTES.cssVars()` au lieu des classes `.pv-*` | `js/views/settings.js` |

### Today (`js/views/home.js`, `ui.js`)

1. **Titre = action suivante.** `h1` contient le nom du soin prioritaire (36 px Nunito 800),
   pas « Good evening ». La date passe dans la barre du haut (12 px, capitales).
2. **Sélection déterministe** : nouvelle fonction pure `nextCareGroup(groups)` dans
   `model.js` — priorité : `overdue` le plus ancien, sinon `today` le plus fréquent, sinon
   rien. Testable sans DOM.
3. **Bouton primaire 60 px** sous la phrase de contexte (`.btn.primary`), puis lien
   secondaire « One at a time ».
4. **« Then »** : les autres groupes en `.row` filaires (68 px, sans carte), 3 maximum.
   Le composant `careGroupHTML` garde son rôle mais rend une variante `hairline`.
5. **Troupeau** : `.pig-strip` (chips 72 px, noms tronqués) remplacé par un rail de cartes
   108 px avec poids et delta (`.rail` / `.pig-card`).
6. **Compteur** : le badge compte les **groupes affichés** (4), pas les lignes par cochon
   (8). Le détail par cochon reste sur Care.
7. **Alerte de poids** : de `.alert` (bannière) à une note de 16 px avec lien vers la
   courbe du cochon.

### Weigh (`js/views/weigh.js`, `js/actions.js`)

1. `h1` « Weigh », sous-titre « Selected: Choupi · last 1,068 g on 23 Nov ».
2. Trois boutons 96 px `aria-pressed` ; **taper un cochon ne sauvegarde plus** : ça
   sélectionne. Le handler `data-weigh-pig` de `actions.js` appelle `selectPig()`.
3. Champ 56 px, label « Grams » + mention « tap to edit », ligne « 23 Nov / 1,068 g ».
4. **Bouton « Save for Choupi » dans un `.dock` sticky** au-dessus de la tab bar.
   `saveWeight(pigId)` est inchangé (validation 50–3000, `weightGuard`, undo).
5. Le feedback existant (`renderWeighFeedback`, carte verte + courbe) est conservé.

### Pig (`js/views/pig.js`, `ui.js`)

1. Hero 76 px + deux actions (Weigh primaire, Edit contour).
2. Segments (`.segments`) → onglets soulignés `.tabs` de 48 px ; `role="tablist"` conservé,
   `aria-current` sur l'onglet actif.
3. Carte poids → bloc sans carte, chiffre 56, delta + date, courbe sans aire.
4. Historique en lignes filaires 68 px (plus de carte).
5. `weightChart` dans `ui.js` : retirer le `<linearGradient>` et le `<path class="area">`.

### Care (`js/views/care.js`)

1. **Une seule anatomie de ligne** : icône 36, titre 19, meta 16, état en mots 15–16,
   coche 48 à droite ; chevron uniquement si la ligne se déplie.
2. « Done for all » quitte l'alignement horizontal avec le chevron : il passe sous le texte
   de la ligne groupée (bouton `soft` 48, pleine largeur du bloc texte). Fin de
   l'ambiguïté « bouton vs chevron ».
3. `.pill` réservé à Archived / Paused ; les états dus s'écrivent en `warnInk`/`accentSoftInk`.

### Settings (`js/views/settings.js`, `js/prefs.js`)

1. Nouvelle rangée **Density** : deux cartes radio « Comfortable / Compact », persistées
   dans `localStorage` (`wheekly.density`), appliquées par `theme-boot.js` avant peinture.
2. Grille de palettes : 5ᵉ carte en pleine largeur (plus de cellule orpheline), swatches
   générés depuis les tokens.
3. « Follow system / Light / Dark » en trois lignes de 56 px, plus de pilule qui casse.

### Ce qui ne change pas

- Les 5 palettes, les 28 tokens, `customPalette`, le clamp de contraste.
- Les routes (`#/`, `#/weigh`, `#/pig/:id`, `#/care`, `#/settings`, `#/symptom/:id`).
- Les 5 onglets et leurs icônes (seul le style de la pastille active change).
- Le modèle de données, l'export/import, le PDF, le service worker hors-ligne.
- La landing à la racine du repo.

---

## Plan d'implémentation en incréments testables

Chaque incrément = un commit poussé, `npm test` vert, captures 360 px en Cream et Dusk
avant/après. Aucun incrément ne touche plus d'un écran à la fois.

### Incrément 1 — Socle (tokens + polices)

- Ajouter les primitives et `[data-density]` à `app.css`, les 2 `@font-face`, `body` 17 px.
- Ajouter les woff2 à `ASSETS` (`sw.js`), bump `1.6.11`, `version.js` aligné.
- **Tests** : `node --test` doit rester vert après mise à jour justifiée de
  `sizing.test.mjs` (voir ci-dessous). Contrast inchangé.
- **Critère** : aucune capture ne doit changer sauf la typo ; aucun texte < 16 px.

### Incrément 2 — Today

- `nextCareGroup()` + test unitaire (4 cas : rien, today, overdue, égalité).
- Nouveau template Today : titre-action, bouton 60, « Then » filaire, rail troupeau, note.
- **Critère** : la première action est visible sans scroll à 360×800 ; le badge compte 4.

### Incrément 3 — Weigh

- Sélection explicite + dock sticky + `data-weigh-pig` = sélection.
- **Critère** : clavier ouvert (simulé par `visualViewport` ou test manuel), le bouton
  reste visible ; un tap sur un cochon ne crée aucune pesée.

### Incrément 4 — Pig

- Hero, onglets soulignés, chiffre 56, courbe sans aire, historique filaire.
- **Critère** : le poids et sa date sont au-dessus de la ligne de flottaison ; les 4
  onglets restent à 48 px.

### Incrément 5 — Care + dossiers

- Anatomie unique, « Done for all » sous le texte, états en mots, suppression de la barre
  latérale `.dossier-card`.
- **Critère** : aucune répétition « Choupi, Miso, Pico » deux fois sur la même ligne ;
  coche et ouverture de détail ne se chevauchent plus.

### Incrément 6 — Settings + densité

- Rangée densité, swatches générés, modes en lignes.
- **Critère** : basculer Compacte ne change ni `--tap` ni la taille du texte ; le réglage
  survit à un rechargement et est inclus dans l'export (ou explicitement exclu, décidé).

### Incrément 7 — Mouvement, SW, captures finales

- Transitions 160 ms, `prefers-reduced-motion`, captures de référence, mise à jour de
  `docs/design/01-audit.md` (score de slop après).

---

## Impact sur les tests (64 passent aujourd'hui)

Trois assertions de `app/tests/sizing.test.mjs` devront être **mises à jour, pas
contournées** :

| Test actuel | Pourquoi il casse | Mise à jour justifiée |
|---|---|---|
| `body font-size === '16px'` | B passe le corps à 17 px | accepter `16–18px` et garder un plancher : `>= 16px`. La contrainte produit est « ≥ 16 », pas « = 16 ». |
| `.btn` min-height `52–56px` | bouton primaire à 60 px (cible pouce) | accepter `56–64px`, avec un plancher 56 et un plafond 64. |
| `.section{margin:NNpx 0}` (regex littérale) | les marges viennent de `--gap` | lire `--gap` dans `:root` et vérifier `24–36px`, au lieu d'une regex sur `.section`. |
| `--nav-h <= 64px` | tab bar à 66 px (labels 12 px + icônes 22 px) | accepter `<= 72px`, en gardant `>= 56px` et des cibles 48 px. |

Tests à **ajouter** :

- `nextCareGroup()` : priorité et déterminisme (aucun DOM).
- `app.css` ne contient aucun `#hex` hors du bloc `:root` (garde anti-dérive des tokens).
- densité : `[data-density="compact"]` ne redéfinit ni `--tap` ni `--fs-body`.
- `sw.js` : les deux polices sont dans `ASSETS` (sinon hors-ligne cassé).

Ne changent pas : `contrast.test.mjs` (aucune palette modifiée), `model.test.mjs`,
`validation.test.mjs`, `currency.test.mjs`, `version.test.mjs` (à condition de bumper
`CACHE_VERSION` et `APP_VERSION` ensemble).

---

## Risques et parades

| Risque | Parade |
|---|---|
| Deux familles pèseraient 163 Ko au premier chargement mobile | **résolu** : une seule famille (Nunito, 38 Ko, déjà en cache), `font-display:swap` |
| Le `dock` sticky passe sous le clavier iOS | tester sur Safari réel ; repli : bouton dans le flux juste après le champ |
| « Titre = tâche » perd le repère « je suis sur Today » | la date reste dans le top bar, l'onglet Today reste actif, le titre de section est le nom du soin — à valider sur captures |
| La densité compacte casse une ligne à 320 px | test à 320 px dans le dernier incrément ; `text-wrap: pretty` sur les phrases |
| Le compteur de groupes (4) contredit Care (8 lignes) | libeller le badge « 4 soins » au lieu d'un nombre nu, ou garder 8 sur Care uniquement |

---

## État d'avancement (livré)

Les sept incréments sont livrés sur `main`, chacun avec ses tests verts et une version de SW
incrémentée. La direction B est en production dans `app/` ; aucune dépendance, aucun build.

| Incrément | Commit | SW | Livré |
|---|---|---|---|
| 1 — Socle | `6ac142e` | `wheekly-v1.6.13` | tokens `--fs-*`, `--s1..--s10`, `--r-*`, `--tap/--row/--pad/--gap/--nav-h`, deux densités, Nunito partout, chiffres tabulaires, 17 px de corps |
| 2 — Today | `5502482` | `wheekly-v1.6.15` | héro = action suivante (`nextCareGroup` pur), « Ensuite » en lignes filaires, rail troupeau, états en mots, plus de tuiles égales ni de barre d'accent |
| 3 — Peser | `ca5be85` | `wheekly-v1.6.16` | cochons au-dessus du champ, sélection sans écriture, champ 56 px tabulaire, dock « Enregistrer pour X » (retour au flux sous 620 px de haut) |
| 4 — Fiche cochon | `442f0fd` | `wheekly-v1.6.17` | hero 76 px + 2 actions, onglets soulignés, poids sans carte (56 px), courbe sans aire ni dégradé, historique filaire |
| 5 — Soins | `5c5c34e` | `wheekly-v1.6.18` | anatomie unique (icône 36, titre 19, meta 16, coche 48), chevron seulement si la ligne se déplie, « Tout fait » sous le texte, pilule réservée à Archivé/En pause |
| 6 — Réglages + densité | `09d901a` | `wheekly-v1.6.19` | carte Densité persistée (`wheekly.density`, appliquée avant peinture), palettes en flex-wrap, accent perso en grille, plus de débordement à 320 px/150 % |
| 7 — Mouvement + docs | (ce commit) | `wheekly-v1.6.20` | transitions 160 ms tokenisées, `prefers-reduced-motion` respecté, docs à jour |

### Écarts assumés par rapport à la maquette

- **Polices** : Nunito seule au lieu de Newsreader + Hanken Grotesk (coût réseau, cohérence).
- **Densité compacte** : `--row 68→54`, `--pad 20→16`, `--gap 36→20` ; `--tap` reste 48 et
  `--fs-body` reste 17, comme le contrat l'exige.
- **Dock de Peser** : sticky seulement au-dessus de 620 px de haut. Sous cette hauteur (clavier
  logiciel ouvert) il repasse dans le flux : un dock collant recouvrait le champ en cours de
  saisie, mesuré à 360×430.
- **Cibles étroites** : à 320 px les cartes de palette et de densité passent sur une colonne au
  lieu de comprimer leur libellé (mesuré : 238 px de large, aucun `scrollWidth` en trop).
- **Chevron des soins** : retiré des lignes à un seul cochon — il n'y avait rien à déplier et
  ses 24 px coûtaient la troisième ligne de « Maison · chaque semaine » à 320 px.
