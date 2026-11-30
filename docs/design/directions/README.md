# Trois directions — Phase A

Trois maquettes statiques, un fichier autonome chacune, mêmes données de démo :
Choupi (1 071 g, +3 g), Pico (1 076 g, −12 g sur deux semaines), Miso (794 g, +6 g) ;
4 soins dont une tâche partagée par les 3 cochons (Nail trim, 32 jours de retard),
une tâche foyer (Cage clean, 2 jours), un soin mono-cochon (Vitamin C pour Pico,
dû aujourd'hui) et une pesée hebdo en retard.

```
directions/
  conservative.html   Direction A — Quiet Ledger
  strong-fit.html     Direction B — One Hand, One Thing   (recommandée)
  divergent.html      Direction C — Field Notes
  fonts/              woff2 auto-hébergés (OFL) pour les maquettes
```

Aperçu : ouvrir le fichier, ou passer les paramètres d'URL :

```
conservative.html?screen=today|weigh|pig&theme=light|dark&density=comfortable|compact
```

Aucune dépendance, aucun script réseau, aucune police distante. Les captures de référence
sont dans `design-shots/direction/` (non commité) sous la forme
`{direction}-{écran}-{thème}-{densité}.png`, prises en CDP (`mobile:true`, DPR 2,75,
360×800, touch activé).

Vérifications automatiques passées sur les 3 × 3 écrans × 2 densités :

- aucune cible interactive sous 48 px dans les deux axes ;
- aucun texte de phrase sous 16 px ;
- `scrollWidth` = 360 (aucun débordement horizontal) ;
- toutes les paires couleur texte/fond ≥ 4,5:1 (et ≥ 3:1 pour les contours) ;
- polices chargées localement (`document.fonts.status === 'loaded'`).

---

## Direction A — Quiet Ledger (conservative)

**Idée :** garder les cartes et la palette actuelles, mais réparer la grammaire — une action
par ligne, un ramp typographique réel, et un espacement qui tient à 360 px.

| | |
|---|---|
| Palette de base | Cream & rose / Dusk (inchangées) |
| Typo | **Nunito** seule (déjà dans `app/fonts`, 0 Ko ajouté) |
| Échelle | label 13 · meta 16 · corps 16 · titre 18 · section 21 · h1 28 · chiffre 44 |
| Espacement | 4/8 ; gutters 20 ; padding carte 20 ; sections 32 ; lignes 76 |
| Rayons | 10 / 14 / 18 / 22 ; bouton pilule |
| Élévation | une ombre de carte, rien d'autre |
| Densité | Confortable / Compacte (lignes 76→64, padding 20→16, sections 32→24) |
| Hauteur Today | 1 578 px (confortable) · 1 482 px (compacte) |

Composition par écran :

- **Today** : date + « Today » + une phrase d'état, puis une carte « priorité » (icône,
  titre 22, meta 16, état ambre, bouton plein largeur 56) et trois lignes à coche.
  Le troupeau en lignes (48 px d'avatar) plutôt qu'en chips de 72 px tronquées.
- **Weigh** : cochons en 3 boutons 104 px, champ 54 px avec ligne de base, ligne « dernier
  poids », bouton « Save 1,071 g for Choupi » visible. C'est le seul ajout fonctionnel :
  l'action de sauvegarde devient explicite.
- **Pig** : hero 68 px, 4 segments, carte poids avec libellé « Latest weigh-in », chiffre
  44, courbe, bouton « Weigh Choupi » et historique en lignes de 76.

Ce qui change : ~120 lignes de CSS (tokens + ramp), 3 templates (`home.js`, `weigh.js`,
`pig.js`), zéro nouveau fichier de police, zéro nouvelle dépendance.
Risque : faible. Limite : c'est une passe de finition de plus ; elle ne change pas la
sensation de produit, et Adam a déjà vu trois passes de finition.

---

## Direction B — One Hand, One Thing (strong-fit) ⭐

**Idée :** l'écran s'ouvre sur l'action suivante, pas sur le nom de l'app ; tout ce qui se
touche est dans le tiers bas, là où le pouce est ; le troupeau et l'historique passent en
rails discrets derrière.

| | |
|---|---|
| Palette de base | Apricot / Dusk |
| Typo | une seule famille arrondie, auto-hébergée — **Nunito** (recommandée, 38 Ko) ou Quicksand (28 Ko) / Figtree (20 Ko), testables dans la maquette |
| Échelle | label 12 · meta 16 · corps 17 · titre 19 · section 23 · h1 36 · chiffre 56 |
| Espacement | 4/8 ; gutters 20 ; padding 20 ; sections 36 ; lignes 68 |
| Rayons | 12 / 18 / 26 / 32 ; bouton 18 (pilule réservée aux états) |
| Élévation | ombre seulement sur ce qui flotte (dock, sheet) |
| Densité | Confortable / Compacte (lignes 68→54, sections 36→20, padding 20→16) |
| Filets | `--rule` = `--border`, éclairci en sombre (`color-mix(border, text 22%)`) |
| Hauteur Today | 1 239 px (confortable) · 1 162 px (compacte) |

Composition par écran :

- **Today** : le titre **est** la tâche (« Nail trim », 36 px serif), une phrase qui dit
  pourquoi maintenant, un bouton 60 px plein largeur, puis « Then » en lignes filaires sans
  carte, puis le troupeau en rail horizontal (3 × 108 px avec poids et delta). L'alerte de
  poids devient une note de 16 px, pas une bannière rouge.
- **Weigh** : cochon sélectionné nommé deux fois (en haut et dans le bouton), champ 56 px
  avec affordance « tap to edit », **dock de sauvegarde sticky** au-dessus de la tab bar.
- **Pig** : hero 76 px, onglets soulignés (48 px) au lieu du segmented box, chiffre 56,
  courbe sans remplissage, historique filaire.

Ce qui change : une seule police au lieu de deux, un ramp plus généreux (corps 17), un dock,
des lignes filaires, un rail. Risque : moyen — mais chaque changement est local à un écran et
testable seul.

Depuis l'itération « typographie douce + thèmes », la maquette porte un panneau **Appearance**
(icône réglages en haut à droite) : les 5 palettes de `app/js/palettes.js`, un accent libre
recalé à 4,5:1 par le même calcul que `customPalette()`, « Follow system », trois polices
candidates (Nunito / Quicksand / Figtree) et la persistance `localStorage`. Tout passe par les
variables CSS : aucune couleur en dur dans un composant. Paramètres d'URL :
`?palette=cream|sage|lavender|apricot|dusk&font=nunito|quicksand|figtree&follow=0|1`.

---

## Direction C — Field Notes (divergent)

**Idée :** un carnet, pas un tableau de bord : une colonne, des filets de 1 px, ni carte ni
pilule ni ombre, l'état écrit en mots, et la courbe tracée à même la page.

| | |
|---|---|
| Palette de base | Sage / Dusk |
| Typo | **Fraunces** (display + corps, 66 Ko) + Nunito (labels) |
| Échelle | label 12 · meta 16 · corps 17 · titre 20 · section 24 · h1 34 · chiffre 60 |
| Espacement | 4/8 ; gutters 22 ; sections 30 ; lignes 64 |
| Rayons | 3 / 6 / 8 ; bouton 3 |
| Filets | `--rule` = `--border`, éclairci en sombre (`color-mix(border, text 24%)`) |
| Élévation | aucune (filets) |
| Densité | Confortable / Compacte (lignes 64→54, sections 30→20) |
| Hauteur Today | 1 376 px (confortable) · 1 303 px (compacte) |

Composition par écran :

- **Today** : date en gutter (« 30 NOVEMBER · MONDAY »), titre 34, phrase de synthèse, puis
  des notes numérotées 01/02/03 séparées par des filets. La note 01 a le seul aplat de la
  page ; les autres ont un « Mark done → » souligné. Le troupeau est un tableau
  definition-list, le poids à droite.
- **Weigh** : cochons en lignes filaires avec leur dernier poids, champ 60 px sur une règle,
  bouton aplat carré.
- **Pig** : nom 40 px, onglets texte, chiffre 60, courbe 1,6 px sans aire, historique
  tabulaire.
- **Tab bar** : mots seulement, 56 px de haut, soulignement actif (risque assumé : moins
  scannable que des icônes).

Ce qui change : toute la grammaire visuelle (suppression des cartes), un fichier de police,
une refonte des feuilles de style et des templates. Risque : élevé sur une app qui marche ;
la lisibilité du serif à 360 px est correcte mais moins robuste que le sans.

---

## Comparaison honnête

| Critère | A | B | C |
|---|---|---|---|
| Répond au « design insuffisant » d'Adam | partiellement | **oui** | oui |
| Risque d'implémentation | faible | moyen | élevé |
| Poids ajouté (polices) | 0 Ko | 38 Ko | 66 Ko |
| Lit la hiérarchie en 1 seconde | non | **oui** | oui |
| Tient à 360 px sans scroll pour l'action | oui | **oui** | oui |
| Reste « doux et cosy » sans gadget | oui | **oui** | oui (plus austère) |
| Marge de manœuvre pour les 5 palettes | bonne | bonne | moyenne (le papier dépend du fond) |
| Différenciation vs l'existant | faible | **forte** | très forte |
