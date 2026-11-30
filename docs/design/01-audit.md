# Wheekly — Audit de l'existant (Phase A, 30/11/2026)

Périmètre : `app/` tel qu'en ligne (`main` = `origin/main`, SW `wheekly-v1.6.10`),
`app.css` (652 l.), `app/index.html`, `app/js/views/*`, `app/js/palettes.js`,
`app/tests/*`. Aucun fichier de `app/` n'a été modifié.

## 0. Ce qui a réellement tourné

| Vérification | Résultat |
|---|---|
| `node --version` | v22.23.5 |
| `npx impeccable --version` | 4.12.1 (installé via npx, réseau OK) |
| `npx impeccable detect app/ --json` | **exit 2**, 3 findings (voir §1) |
| `npx impeccable detect http://127.0.0.1:8765/index.html --viewport 390x844` | **échec** : aucun binaire Chrome/Chromium local (`No Chrome… found; set IMPECCABLE_BROWSER`). Le navigateur des captures est distant, pas exposé comme exécutable. Scan URL non réalisé. |
| Captures | 10 captures, émulation CDP `mobile:true`, DPR 2.75, 360×800, touch activé, palettes Cream et Dusk (`audit-shots/`, non commité) |
| Mesures DOM | `getBoundingClientRect`, `getComputedStyle`, `scrollWidth` sur les 5 écrans |
| Contraste | recalcul des 19 paires texte + 5 paires UI sur les 5 palettes via `palettes.js` |
| Tests | `npm test` → 64 pass, 0 fail |

`npx impeccable detect` n'a scanné que les fichiers (pas le rendu) : ses 3 findings sont des
motifs statiques, pas un jugement visuel.

## 1. Findings Impeccable (déterministes)

```
warning  side-tab      app/app.css:565  border-left:4px solid var(--accent)
warning  side-tab      app/app.css:566  border-left:4px solid var(--ok)
warning  cream-palette app/index.html   fond crème rgb(253,247,240)
```

- **side-tab** : `.dossier-card.open` / `.dossier-card.resolved` utilisent une barre
  latérale colorée pour coder l'état. C'est de la décoration qui prétend être de
  l'organisation ; un mot (« Open », « Resolved ») est déjà présent dans la carte.
  À supprimer, pas à recolorer.
- **cream-palette** : le fond crème est un défaut de « goût par réflexe » **dans l'absolu**.
  Ici il est le choix produit assumé (doux, cosy) et il est l'une des 5 palettes, pas une
  valeur imposée. Je ne le traite pas comme un bug ; je note qu'il faut que la palette
  par défaut reste un choix, pas une fatalité (d'où le réglage de densité et les variantes
  de palette).

## 2. Slop Diagnostic (claude-design, 10 tells)

Score actuel : **4 / 10**.

| # | Tell | Déclenché ? | Preuve |
|---|---|---|---|
| 1 | Tech gradient | non | seul dégradé : aire sous la courbe (`#wgrad`), informationnelle |
| 2 | Generic tech hue | non | accent rose terreux, pas indigo/violet |
| 3 | Feature-tile grid | **oui** | Today = 4 cartes de soin de poids visuel identique, icône + titre + meta + action ; aucune priorisation |
| 4 | Accent rail | **oui** | `.dossier-card` `border-left:4px` (confirmé par Impeccable) |
| 5 | Unearned blur | non (inerte) | `.tabbar` a `backdrop-filter:blur(12px)` **sur un fond opaque** (`var(--surface)`) : coût GPU, zéro pixel flouté. Tell présent dans le code, invisible au rendu. |
| 6 | Monument stat | non | le 2,6 rem est une donnée réelle (poids), pas un chiffre décoratif |
| 7 | Icon topper | **oui** | `.empty-art` en pastille au-dessus du texte des états vides (`start-card`, `calm-card`, `.empty`) |
| 8 | Center stack | non (limité) | seul l'état vide est centré ; le reste est aligné à gauche |
| 9 | Default type | non | Nunito auto-hébergé, choisi ; pas Inter/system-ui par défaut |
| 10 | Wrong surface | **oui** | Today est une surface **Operate** composée comme un flux de cartes égales, précédé d'un salut (« Good evening ») et d'une date — un rythme de surface Decide. C'est la cause racine des tells 3 et 7. |

Les tells 3, 8 et 10 sont des causes : on re-compose, on ne recolore pas. Les tells 4 et 7
sont de la décoration à retirer, remplacée par de la hiérarchie (taille, graisse, espace).

## 3. Surfaces (une primaire par écran)

| Écran | Surface primaire | Justification | Ce que la composition actuelle fait |
|---|---|---|---|
| **Today** | **Operate** | l'utilisateur agit sur ce qui est dû | flux de cartes égales + salut + date → hiérarchie absente |
| **Care** | **Operate** | liste d'actions à cocher | correct, mais deux grammaires de ligne coexistent (§4.3) |
| **Weigh** | **Operate** | un chiffre, un cochon, un geste | correct ; l'action de sauvegarde est implicite (§4.4) |
| **Pig** | **Monitor** (poids) | on observe un état qui change | le chiffre domine, mais 4 segments + 2 boutons + notes avant lui |
| **Symptom dossier** | **Monitor** | chronologie datée à lire | correct ; la carte-dossier ajoute une barre latérale décorative |
| **Vet** | **Compare** puis **Inspect** | coûts alignés, puis détail | lignes correctes, total lisible ; le bouton « Add visit » est un `.link` sans affordance |
| **Settings** | **Configure** | réglage, divulgation progressive | correct ; la grille de palettes laisse une cellule orpheline (5 items / 2 colonnes) |

## 4. Constats, du plus structurant au plus fin

### 4.1 Today : une seule surface, quatre poids identiques

Fichiers : `js/views/home.js` (l. 91-120), `app.css` `.section` (l. 113), `.section-head`
(l. 114), `.care-row` (l. 289), `.count-dot` (l. 584).

Mesures à 360×800 (3 cochons, 4 soins dus) :

- `h1` top **80 px**, hauteur 34 ; premier `.care-row` top **224 px** ; `.pig-strip` top
  **726 px** ; hauteur du document **1 182 px** sans alerte de poids (**1 564 px** avec
  l'alerte Pico −72 g utilisée pour les captures) ; tab bar 60 px.
- Donc : 4 lignes de 93 px, toutes au même poids, puis le troupeau qui commence juste
  au-dessus de la barre d'onglets. La longueur n'est pas le problème ; **l'absence de
  premier plan** l'est.
- Le badge `.count-dot` affiche **8** alors que l'écran montre **4** lignes : il compte
  les lignes par cochon (`todoCount`), pas les groupes affichés. Aucun « + 4 more » n'est
  rendu (calcul `hidden` dans home.js l. 89). Deux unités de comptage sur le même écran.

### 4.2 Le ramp typographique est un continuum, pas une échelle

`app.css` utilise, sur Today, **9 tailles** : 28 / 20 / 17.28 / 16 / 15.36 / 14.4 / 14 /
13.12 / 12.8 px. 21 nœuds de texte sont à 14 px (meta de lignes, `.tiny`, `.pig-row .meta`,
`.log-item .when span`). Sur Pig : 12 nœuds à 14 px, 9 à 15.04, 5 à 13.12, 4 à 12.

Ce n'est pas une violation de la règle « courant ≥ 16 px » (le corps est à 16 px, les
phrases longues aussi — vérifié : 0 phrase < 16 px). C'est un problème de **signal** :
`h1` 28 px et `h2` de section 17,28 px sont trop proches du corps 16 px, et le meta 14 px
crée un troisième niveau flou. Résultat : tout se lit au même niveau, et l'œil n'a aucun
point d'entrée autre que la couleur.

### 4.3 Deux grammaires de ligne dans Care / Today

Fichiers : `js/views/care.js`, `careRowHTML` (l. 31-51) vs `careGroupHTML` (l. 58-82) ;
`app.css` `.care-row` (l. 289) vs `.care-group-row` / `.group-done` (l. 312-315).

- Tâche partagée par cochons : bouton plein « Done for all » (`btn sm soft group-done`,
  ~113×48) + chevron d'expansion.
- Tâche foyer : pastille de coche ronde 48 px (`.check-btn`) + menu `⋯`.
- Tâche d'un seul cochon : coche + chevron + menu.

Trois anatomies pour la même intention (« marquer fait »). C'est ce qui fait dire à un
lecteur extérieur que « deux applis se sont rencontrées » ; c'est aussi ce qui rend
« Done for all » ambigu à côté d'un chevron qui, lui, ouvre un détail. Capture
`audit-shots/current-360-care-cream.png`.

### 4.4 Weigh : l'action de sauvegarde est implicite

Fichiers : `js/views/weigh.js` (l. 17-37), `js/actions.js` `saveWeight` (l. 524-570).

Le titre dit « Who is on the scale? » et le sous-titre « Tap a pig to save the number ».
Il n'y a **aucun bouton Save** : taper un cochon enregistre le contenu du champ. Le champ
a un placeholder `0` et une valeur vide au premier rendu, donc un tap sur un cochon avant
saisie déclenche un toast d'erreur (« Enter a weight between 50 and 3000 g ») — pas une
donnée fausse, mais un aller-retour évitable.

Les garde-fous existent et sont bons : validation 50–3000 g, `weightGuard` avec feuille de
confirmation si l'écart est suspect, toast « Undo » de 5 s. Le problème est
**d'affordance**, pas de sûreté : on ne voit pas où est le bouton, ni pour quel cochon on
enregistre. Le champ (`.grams-input`, 2,4 rem, 67 px de haut, 296 px de large) est correct
en taille mais ressemble à un affichage, pas à un champ.

### 4.5 Barre d'onglets : blur inerte et pastille trop haute

`app.css` l. 442-469 : `.tabbar` a `backdrop-filter:blur(12px)` avec
`background:var(--surface)` **opaque** (l. 445-446). Le blur ne floute rien : coût GPU
pour zéro effet. La pastille active fait 52×28 px derrière une icône de 23 px
(l. 460-463), et le label est à 12,8 px. Hauteur totale 60 px, cibles 70×49 px : conforme,
mais l'onglet actif se lit surtout par la couleur (tell d'accessibilité : état porté par la
couleur seule, sans changement de graisse ni de forme du label).

### 4.6 Couleurs en dur hors du système

`app.css` l. 624-628 : 10 valeurs hexadécimales (4 par palette) dans les règles
`.pv-cream i:nth-child(n)` … `.pv-dusk`. Elles dupliquent `palettes.js` et **dériveront**
à la première retouche de palette. `app.css` l. 346 : `color:#fff` sur `.thumb-date`
(sur un voile `--overlay`, donc à peu près safe, mais hors tokens).
C'est exactement ce que la contrainte « toute direction s'exprime par tokens » interdit :
la grille de prévisualisation doit être générée depuis `cssVars(palette)`, pas recopiée.

### 4.7 Settings : grille orpheline et label qui se casse

`app.css` `.palette-grid` (l. 630) : 5 palettes en 2 colonnes → une cellule vide en bas à
droite. Les noms de palette sont à 14,08 px (`.palette-card b`), les descripteurs à
13,12 px. Les boutons « Follow system / Light / Dark » sont dans une rangée `flex:1 1 30%`
(l. 649-650) : « Follow system » passe sur deux lignes dans une pilule de 48 px (capture
`current-360-settings-cream.png`). Ce n'est pas cassé, c'est serré.

### 4.8 Ce qui est déjà bon (à ne pas casser)

- Contrastes : **toutes** les paires texte des 5 palettes ≥ 4,5:1 ; `borderStrong`
  entre 3,09 et 4,16:1 sur le fond (au-dessus du seuil 3:1 des éléments d'interface).
- Aucune cible interactive sous 48 px sur les 5 écrans (mesuré, les deux axes).
- Aucun débordement horizontal à 360 px (`scrollWidth` = 360 sur les 5 écrans).
- L'alerte de poids est passée en ambre, pas en rouge, et tient en deux lignes
  (`.alert.compact`, l. 229) — conforme à la revue du 30/11.
- `prefers-reduced-motion` coupe toutes les transitions (l. 492-494).
- Le groupement « une ligne par soin partagé, coches par cochon au dépliage » résout la
  répétition (`.care-block`, l. 310-320).

## 4 bis. Après la direction B (mesuré le 1ᵉʳ déc. 2026)

Les trois avis d'Impeccable et les dix « tell » sont traités :

- `side-tab` (app.css 565-566) : la barre latérale accentuée des cartes de dossier a été
  supprimée ; les cartes de soin n'existent plus (lignes filaires).
- `cream-palette` : Cream & rose reste le défaut assumé ; les 5 palettes sont générées depuis
  `palettes.js`, aucun hex hors `:root`.
- Tell 3 (tuiles égales) : Today n'a plus qu'un héro et des lignes.
- Tell 4 (rail d'accent) : plus aucune `border-left`.
- Tell 5 (`blur` inerte) : `backdrop-filter` retiré de `.tabbar` comme du dock.
- Tell 7 (icône en topper) : `.empty-art` n'est plus une icône au-dessus d'un titre.
- Tell 10 (mauvaise surface Today) : le héro porte l'action suivante, pas un salut.

Mesures après refonte (Chromium, DPR 2,75, mobile, touch) :

| Écran | `scrollWidth` 360 / 320 | Cibles < 48 px | Texte de phrase < 16 px |
|---|---|---|---|
| Today | 360 / 320 | 0 | 0 |
| Cochons | 360 / 320 | 0 | 0 |
| Peser | 360 / 320 | 0 | 0 |
| Soins | 360 / 320 | 0 | 0 |
| Réglages | 360 / 320 | 0 | 0 |
| Fiche cochon (4 onglets) | 360 / 320 | 0 | 0 |

À 320 px avec le texte à 150 %, aucune page ne déborde (`scrollWidth` = `clientWidth`) et
aucune cible ne descend sous 48 px. Les seuls textes sous 16 px sont les labels en capitales
(`--fs-label`, 12 px : onglets, dates de barre haute, pastilles) et le mot « Toucher pour
modifier » — jamais une phrase.

## 5. Diagnostic en une phrase

L'app respecte déjà toutes les contraintes dures ; ce qui ne va pas est **compositionnel** :
Today traite quatre actions de valeur différente comme quatre cartes identiques, et le
système typographique n'a pas assez d'écart entre le titre, la section et le corps pour
que l'œil trouve un premier plan. Ajouter une couche de peinture (couleur, ombre, radius)
n'y changerait rien.

## 6. Non vérifié

- Téléphone réel d'Adam (iOS/Android, clavier virtuel, zoom système). Les captures sont
  une émulation Chromium 360×800 DPR 2,75.
- Safari iOS : `100dvh`, `backdrop-filter`, `color-mix`, comportement du clavier sur
  `position:sticky`.
- VoiceOver / TalkBack, navigation clavier complète, zoom 200 %.
- Le scan URL d'Impeccable (pas de Chrome local).
- Les performances de rendu sur un vrai appareil bas de gamme.
