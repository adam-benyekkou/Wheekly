# Wheekly — Design system

> Le contrat visuel de l'app. Format aligné sur la sortie attendue de la commande
> `document` d'Impeccable (tokens → échelle → composants → règles), écrite à la main :
> la commande `document` est un skill hébergé, pas une sous-commande du CLI `npx`.
>
> Tout ce qui est écrit ici doit être vrai dans `app/app.css` après implémentation.
> Aujourd'hui, ce fichier décrit **la cible** ; l'écart avec l'existant est listé dans
> `01-audit.md`.

## 1. Architecture des tokens

Trois couches, dans cet ordre. Aucune valeur ne saute une couche.

```
palette (28 tokens couleur)  →  sémantique (--bg, --text, --surface…)
                             →  primitives (espace, rayon, type, mouvement)
                             →  composants (classes)
```

- **Couleur** : uniquement les 28 tokens de `app/js/palettes.js`
  (`bg, bgAlt, surface, surfaceAlt, text, textSoft, border, borderStrong, accent, accentInk,
  accentSoft, accentSoftInk, primary, primaryInk, ok/okSoft/okInk, warn/warnSoft/warnInk,
  danger/dangerSoft/dangerInk, tab, grid, shadow, overlay`). Un composant ne référence
  jamais un hex, ni un nom de palette (`cream`, `sage`…), seulement un rôle.
- **Primitives** : déclarées une fois dans `:root`, redéfinies par `[data-density]`,
  `[data-palette]` et `prefers-color-scheme` (ou `data-mode`). Jamais dans une règle de
  composant.
- **Composants** : consomment les primitives. Une taille en dur dans une classe est un bug.

## 2. Couleur

Cinq palettes, deux polarités (4 claires + 1 sombre). Le mode suit `system` par défaut ;
une palette sombre force `dark`.

| Palette | Rôle | bg | accent | Usage |
|---|---|---|---|---|
| Cream & rose | défaut | `#FDF7F0` | `#A24F52` | chaud, neutre, historique |
| Sage | calme | `#F6F7F0` | `#55704F` | végétal, moins sucré |
| Lavender | doux | `#F8F5FA` | `#6A5080` | alternative froide |
| Apricot | chaud | `#FEF6EC` | `#A65A32` | ambre, fin de journée |
| Dusk | sombre | `#272120` | `#F0A9A6` | nuit, lumière basse |

Règles :

- **Le contraste est testé, pas estimé** : `app/tests/contrast.test.mjs` couvre 19 paires
  texte (≥ 4,5:1) et 5 paires d'interface (≥ 3:1) pour chaque palette **et** pour les
  accents libres. Toute nouvelle paire utilisée dans un composant doit être ajoutée au test.
- **L'ambre porte le retard, le rouge est réservé à l'alerte de poids.** `warn*` pour
  « 32 days late », `danger*` pour une chute de poids. Jamais l'inverse.
- **Pas de dégradé décoratif.** Le remplissage sous la courbe de poids a été supprimé en
  incrément 4 : la courbe se lit à la ligne, aux points et aux deux étiquettes, et le
  `<linearGradient>` n'existe plus dans `ui.js`.
- **Accent = interaction.** L'accent colore l'onglet actif, le focus, le lien ; pas les
  fonds de carte. Une carte teintée veut dire « priorité », pas « décoration ».

## 3. Typographie

Deux familles maximum. Une seule si la direction le permet.

| Direction | Display | Texte / UI | Poids | Coût (woff2 latin) |
|---|---|---|---|---|
| A — Quiet Ledger | Nunito | Nunito | 600 / 800 / 900 | 1 fichier, déjà dans `app/fonts` |
| B — One Hand (recommandée, retenue) | Nunito 800 | Nunito 400–700 | 400–800 | 1 fichier, 38 Ko |
| C — Field Notes | Fraunces | Nunito + Fraunces | 400 / 600 / 800 | 66 Ko |

Décision : la direction B est livrée avec **Nunito seule** (le fichier déjà présent dans
`app/fonts/nunito-latin.woff2`, subset latin + U+202F). Deux familles coûteraient 163 Ko de
réseau pour un gain que la maquette ne montre pas ; une seule famille tient la promesse
« doux et cosy » et laisse les tokens décider de la hiérarchie.

Échelle cible (px, mobile) :

| Rôle | Taille | Interligne | Graisse | Note |
|---|---|---|---|---|
| `--fs-label` | 12–13 | 1.2 | 700–800 | capitales, `letter-spacing .08–.14em`, **jamais une phrase** |
| `--fs-meta` | 16 | 1.45 | 500–600 | dates, noms de cochons, fréquences |
| `--fs-body` | 16–17 | 1.5 | 400–600 | toute phrase |
| `--fs-title` | 18–20 | 1.3 | 600–700 | titre de ligne |
| `--fs-h2` | 21–24 | 1.2 | 500–700 | titre de section |
| `--fs-h1` | 28–38 | 1.1 | 500–900 | un seul par écran |
| `--fs-num` | 44–60 | 1.05 | 500–900 | poids en grammes, chiffres tabulaires |

Règles :

- **Jamais deux tailles pour le même rôle.** Si une ligne a besoin d'être plus forte, on
  monte d'un cran dans l'échelle, on n'invente pas `font-size: 1.03rem`.
- **Chiffres tabulaires** pour tout nombre qui bouge (poids, coûts, compteurs) :
  `font-variant-numeric: tabular-nums`.
- **Pas d'italique synthétique.** Une seule famille est chargée par graisse droite ; on
  n'utilise `font-style: italic` que si un fichier italique est livré. L'emphase passe par
  la graisse, la couleur ou un soulignement.
- **Pas d'eyebrow** (petit label au-dessus d'un titre). Supprimé à la passe précédente, ne
  pas le réintroduire sous un autre nom.
- Un label en capitales n'est pas du texte courant : interdit pour une phrase, interdit
  sous 12 px.

## 4. Espacement

Base 4 px, échelle 4/8 uniquement. Pas de valeur hors échelle.

```
--s1 4   --s2 8   --s3 12   --s4 16   --s5 20   --s6 24
--s7 32  --s8 40  --s9 48   --s10 64
```

| Usage | Confortable | Compacte |
|---|---|---|
| Gouttière latérale | 20 | 18 |
| Padding de carte | 20 | 16 |
| Écart entre sections | 32 | 24 |
| Hauteur de ligne de soin | 76 | 64 |
| Hauteur d'onglet | 64 | 60 |
| Cible tactile minimale | 48 | 48 (inchangé) |

Règles :

- **La densité ne touche jamais les cibles tactiles ni la taille du texte courant.** Elle
  change les paddings, les hauteurs de ligne et les écarts de section. Un mode « compacte »
  qui descend une cible sous 48 px n'est pas un mode compacte, c'est un bug.
- Une seule valeur d'espace par intent (`gap`, `padding`, `margin`), pas d'addition
  « 18 + 3 px ».

## 5. Rayons

| Direction | échelle | carte | bouton | champ |
|---|---|---|---|---|
| A | 10 / 14 / 18 / 22 | 18 | pilule | 14 |
| B | 12 / 18 / 26 / 32 | 26 | 18 (pilule réservée aux états) | 18 |
| C | 3 / 6 / 8 | 0 (règles) | 3 | 0 |

Règle : **la pilule est un état, pas un défaut.** Badge, compteur, onglet actif = pilule.
Bouton plein largeur = rayon de la direction. Une carte n'est jamais une pilule.

## 6. Élévation

- **A** : une seule ombre (`0 6px 18px rgba(shadow,.07)`) sur les cartes, rien d'autre.
- **B** : pas d'ombre sur les listes ; une ombre uniquement sur ce qui flotte (dock,
  bottom sheet) et `--sh-float` pour le sheet.
- **C** : aucune ombre. La séparation est une règle de 1 px.

Pas de `backdrop-filter` sur une surface déjà opaque : c'est un coût GPU pour zéro pixel
(l'existant le fait sur `.tabbar`, voir audit).

**Filets** : un séparateur est une couleur dérivée, pas une opacité. Primitive `--rule` :
`var(--border)` en clair, `color-mix(in srgb, var(--border), var(--text) 22%)` en sombre.
En Dusk, `--border` sur `--bg` ne fait que 1,5:1 ; sans dérivation, les lignes disparaissent
sur un écran à faible luminosité.

## 7. Mouvement

| Paramètre | Valeur |
|---|---|
| Durée | 120–180 ms |
| Courbe | `cubic-bezier(.2,.7,.3,1)` |
| Propriétés | `opacity`, `transform`, `background-color`, `border-color` |
| Interdit | boucle, rebond, parallaxe, animation au scroll, `height`/`width` |

- Chaque interaction a un état `:active` d'un pixel de translation maximum, jamais un
  rebond.
- `@media (prefers-reduced-motion: reduce)` coupe transitions et animations globalement,
  et **aucun contenu ne dépend d'une animation pour apparaître**.
- Le feedback d'une action est un changement d'état visible (coche, ligne qui se met à
  jour, toast sobre), pas une animation qui masque l'attente.

## 8. Composants

### Row (ligne de soin / pesée / visite)

```
[icône 36–42]  Titre 18–20            [état / valeur]  [action 48]
               Meta 16 (fréquence, cochons, date)
```

- Hauteur 64–76 px selon densité, séparateur 1 px `--border`, pas de carte par ligne
  quand plusieurs lignes se suivent.
- **Toute la ligne est la cible** quand elle ouvre un détail. Une action secondaire
  (coche) est une cible de 48 px à droite ou en dessous, jamais un lien de 20 px.
- L'état est un mot ou une puce, jamais une barre latérale colorée (le `border-left` de
  `.dossier-card` est à supprimer).

### Button

- Primaire : plein, `--primary` / `--primaryInk`, hauteur 56–60, largeur du conteneur sur
  mobile. Un seul primaire visible par écran.
- Secondaire : `--accent-soft` ou contour `--border-strong`, hauteur ≥ 48.
- Destructif : contour `--danger`, jamais plein rouge.
- Libellé = verbe + objet (« Save for Choupi », « Done for all three »), jamais « OK ».

### Card

- Une carte = un groupe qui a un sens (un cochon, une alerte, un formulaire). Pas de carte
  autour d'une seule ligne, pas de carte dans une carte au-delà de deux niveaux.
- Pas d'ombre sur une carte en liste (B, C) ; A garde l'ombre unique.

### State / pill

- `warnSoft/warnInk` = en retard ; `accentSoft/accentSoftInk` = dû aujourd'hui ;
  `okSoft/okInk` = fait / à jour ; `danger*` = alerte de poids uniquement.
- Dans les directions B et C, l'état s'écrit en mots (16 px, couleur `warnInk`) plutôt
  qu'en pilule. C'est un choix de direction, pas une règle globale.

### Tab bar

- 5 onglets max, 56–64 px de haut, cible pleine largeur, label 12 px minimum.
- Actif : `--accent` + pastille `--accent-soft` (A, B) ou soulignement (C). Jamais un
  bouton surélevé au centre.
- Badge = nombre de choses à faire, pas un point rouge permanent.

### Sheet (modal)

- Bottom sheet sur mobile, dialogue centré ≥ 720 px.
- Poignée, titre, fermeture 48 px, focus piégé, `Esc`, retour au déclencheur.
- Le clavier ne doit jamais recouvrir le champ : `scroll-padding-bottom` + `100dvh`.

### Field

- Label visible au-dessus (pas de placeholder-comme-label), 16 px de texte saisi,
  bordure 1,5 px `--border-strong`, focus `--accent` + halo `--accent-soft`.
- Un champ numérique se montre comme un champ : caret visible, affordance de saisie, unité
  en suffixe lisible.

### Chart

- Ligne 1,6–2,6 px, points 3–4 px, grille pointillée discrète, dernier point plein.
- Deux repères texte maximum (début / fin) ; pas d'axes complets sur 360 px.
- L'aire sous la courbe est optionnelle ; si elle est retirée, la lecture ne change pas.

## 9. Règles d'usage (le « jamais »)

1. Pas de couleur en dur hors `:root` et `palettes.js`.
2. Pas de composant spécifique à un écran quand une variante suffit.
3. Pas de texte de phrase sous 16 px ; pas de label capitales au-dessus de 3 mots.
4. Pas de cible sous 48 px, y compris les liens de texte et le logo.
5. Pas d'ombre, de blur ou de dégradé qui ne code pas une élévation réelle.
6. Pas d'icône décorative au-dessus d'un titre de section (icon topper).
7. Pas de contenu centré sur plus d'une carte à la fois (center stack).
8. Pas d'état porté uniquement par la couleur : toujours un mot ou une icône en plus.
9. Pas d'animation qui retarde une action ou masque un changement d'état.
10. Pas de texte qui explique l'interface elle-même (« Tap a pig to save the number » est
    acceptable une fois ; deux phrases d'explication sur le même écran, non).

## 10. Comment une nouvelle direction s'exprime

Une direction n'est **jamais** un nouveau jeu de couleurs en dur. Elle fournit :

1. une palette de base parmi les 5 (ou une 6ᵉ entrée dans `PALETTES` avec les 28 tokens) ;
2. des valeurs pour les primitives non-couleur (espace, rayons, type, élévation, mouvement) ;
3. une composition par surface (voir `PRODUCT.md` §8) ;
4. ses composants dérivés, tous construits sur §8.

Les trois variantes de la Phase A sont documentées dans `directions/README.md` et
implémentées en HTML autonome dans `directions/*.html`.
