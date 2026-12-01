# Wheekly — identité « cochon d'inde »

Proposition, phase de choix. Rien n'est branché : **aucun fichier de `app/` n'a été modifié**.
Tout vit dans `docs/design/brand/` et se regarde dans `docs/design/brand/index.html`.

Trois pistes, un même animal, trois degrés de détail. Chacune livre `logo.svg`, `logo-mono.svg`,
`logo-wordmark.svg` (mot « Wheekly » vectorisé depuis Nunito 700, pas de police à charger),
`icon-app.svg`, `icon-app-maskable.svg` et `favicon.svg`. Tous les fichiers font moins de 4 Ko.

---

## 1. Les trois pistes

### A — Silhouette (`a-silhouette/`)
Une seule forme pleine, une seule couleur : la tête du Chon de profil, oreille qui retombe,
œil, nez et bouche **perforés** (trous evenodd, donc transparents — rien à colorer).
C'est la marque la plus sobre et la plus solide : elle tient à 16 px sans se déformer.
`logo.svg` 0,7 Ko · `logo-mono.svg` 0,5 Ko · `logo-wordmark.svg` 3,4 Ko.

### B — Portrait doux (`b-portrait/`)
De face, deux couleurs : visage clair (`--wp-accent-soft`) cerné d'encre, joues et intérieur
d'oreilles rose, œil brillant, museau et bouche en Y. C'est la version qui accueille —
elle a une présence, pas seulement un contour. Plus de détails, donc plus fragile en petit.
`logo.svg` 1,9 Ko · `logo-mono.svg` 1,1 Ko · `logo-wordmark.svg` 4,0 Ko.

### C — De profil, sur son foin (`c-profil/`)
Trait épais et arrondi (5/96), deux brins de foin sous le corps, joue et patte suggérées.
La plus chaleureuse, la plus « dessinée à la main », la moins iconique : le trait se referme
vite quand on descend sous 32 px. `logo.svg` 1,2 Ko · `logo-wordmark.svg` 3,8 Ko.

---

## 2. Ce qui est vérifié, et ce qui ne l'est pas

Vérifié (mesures, pas impressions) :

- **Palettes** : les cinq palettes sont lues dans `app/js/palettes.js` et injectées en variables
  CSS. Contrôle au `getComputedStyle` : chaque tuile porte bien son fond et son encre.
  Aucune couleur en dur dans les tracés — seulement `var(--wp-ink, …)`, `var(--wp-accent, …)`,
  `currentColor`, et des valeurs de repli dans un unique bloc `<style>` (les valeurs de
  Crème & rose), pour que le fichier reste juste dans une balise `<img>`.
- **Contraste** de l'encre sur le fond, par palette : 8,8 / 8,7 / 9,3 / 8,8 / 10,3:1.
  Même l'accent reste ≥ 4,75:1 partout (utile si le logo est posé sur `--accent-soft`).
- **Centrage des icônes** : boîte d'encre mesurée après rendu, recentrée à ±1 px du centre
  sur 512, et marge ≥ 123 px sur la version maskable (zone de sécurité 80 % respectée).
- **Lisibilité** : rendus 16 / 32 / 48 / 96 / 192 / 512 px relus un par un. A tient à 16 px
  (un aplat, un œil) ; B tient à 32 px ; C à 48 px.
- **Planche** : aucun débordement horizontal à 360 px (`scrollWidth` = 360), polices locales
  chargées (`document.fonts.status === 'loaded'`), aucun CDN, aucun script.
- SVG propres : `viewBox`, `<title>` + `aria-labelledby`, pas de métadonnées d'éditeur,
  pas d'`id` dupliqué dans la planche (suffixés à l'inlining).

Non vérifié : le rendu sur **vrai** écran d'accueil iOS/Android (icône maskable testée
seulement en cercle/squircle simulé), l'impression, et le rendu sous 16 px.

Honnêteté sur le dessin : A est lue comme un cochon d'inde de profil de façon fiable.
B reste un « petit rongeur mignon » plus générique — c'est le prix d'un visage de face
en aplat, et c'est pour ça qu'elle n'est pas recommandée comme marque principale.
C est la plus ambiguë seule ; le foin fait beaucoup du travail.

---

## 3. Règles d'usage

- **Zone de protection** : au moins la largeur d'une oreille libre autour de la marque
  (≈ 1/5 de sa hauteur). Aucun texte, aucun bord de carte n'y entre.
- **Tailles minimales** : marque seule 24 px (A et B), 32 px (C) ; logo + mot 108 px de large ;
  favicon 16 px (A seulement) ; icône d'installation 192 et 512 px.
- **Ne pas** : étirer, incliner, ajouter une ombre ou un dégradé, changer la couleur d'un
  seul élément, animer la marque. Sur photo, poser un voile avant.
- **Monochrome** : `logo-mono.svg` est en `currentColor` pur. Sur fond sombre, il suffit de
  mettre `color` à la valeur claire de la palette (planche, section « sur fond sombre »).
- **Ne pas mélanger les pistes** : une seule marque à la fois. B peut accompagner A comme
  illustration d'état vide, jamais comme favicon.

---

## 4. Éléments de style (`elements/`)

| Élément | Fichier | Poids | Où |
|---|---|---|---|
| Pastille de repli | `avatar.svg` | 1,0 Ko | `app/js/avatar.js`, à la place de l'initiale |
| État vide | `empty-state.svg` | 1,1 Ko | `app/js/empty-state.js` (premier lancement, aucun soin) |
| Micro-icônes 24 px | `icon-{weigh,care,vitc,nails,cage,vet}.svg` | 0,33–0,40 Ko | listes de soins, raccourcis |
| Motif pattes + foin | `pattern.svg` (tuile 96) | 0,75 Ko | fond de landing, écran hors ligne |

Les six icônes partagent la même grille 24 px, le même trait de 2 px et les mêmes
embouts arrondis. Le motif s'utilise à 6–9 % d'opacité, jamais au-dessus.

---

## 5. Coût d'une adoption

| Geste | Fichiers | Coût | Risque |
|---|---|---|---|
| Icône d'installation | `app/icons/icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png` (régénérés depuis `icon-app*.svg`) | +30 à 60 Ko de précache | **`sw.js` : ajouter les fichiers au précache et bumper `CACHE_VERSION`**, sinon les anciennes icônes restent servies |
| Manifeste | `app/manifest.webmanifest` (`icons`, éventuellement `background_color`) | 0 | faible, mais à faire en même temps que les PNG |
| Marque d'en-tête | `app/index.html` → `.brand-mark` (déjà présent, vide) + `app.css` | +0,7 Ko inline | nul si inliné en SVG (pas de requête) |
| Favicon | `app/index.html` `<link rel="icon">` + `favicon.svg` | +0,7 Ko | nul |
| Pastille de repli | `app/js/avatar.js` (retour de `pigAvatar`) + `app.css` | +1 Ko inline | faible ; l'initiale reste le repli texte |
| État vide | `app/js/empty-state.js` | +1,2 Ko inline | faible |
| Landing | `index.html` racine (hors périmètre ici) | — | à traiter séparément |

Règle : **tout inliner** en SVG dans les vues (0 requête, palettes vivantes). Seuls les PNG
d'icône passent par le précache, et c'est là qu'il faut toucher `sw.js` avec précaution.

---

## 6. Recommandation

**Piste A**, la silhouette.

Elle est la seule qui reste elle-même à toutes les tailles : un aplat, un œil, une oreille —
rien qui s'efface à 16 px. C'est aussi la moins chère (0,7 Ko, un seul chemin) et la plus
facile à poser en `currentColor` dans l'en-tête existant. Elle ne fait pas mascotte :
elle ressemble à une marque, pas à un personnage, ce qui colle à un carnet de santé.

Pour la chaleur du produit, garder **le portrait de B comme illustration d'appoint**
(état vide, écran d'installation) : deux images, une seule marque. C est jolie mais
trop fragile en petit ; elle peut servir de dessin éditorial sur la landing, jamais d'icône.
