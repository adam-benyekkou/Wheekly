# Wheekly — Product brief

> Document de référence pour toute décision de design. Si une maquette ou un composant
> contredit ce fichier, c'est la maquette qui a tort.
> Dernière mise à jour : 30 novembre 2026 · Phase A de la refonte.

## 1. Ce qu'est Wheekly

Un carnet de santé local pour cochons d'Inde : pesées avec courbe par animal, rappels de
soins, photos de symptômes datées, visites vétérinaires et coûts. Une PWA installable,
sans compte, sans serveur, sans build step. Tout vit dans IndexedDB sur le téléphone ;
une sauvegarde est un fichier JSON qu'on exporte soi-même.

## 2. Pour qui

Des propriétaires de cochons d'Inde — souvent 1 à 4 animaux, souvent en France/UE, souvent
des adultes qui ont déjà un véto et qui ont déjà cherché « mon cochon d'Inde perd du poids »
sur Reddit ou un forum.

Le contexte d'usage décide de l'interface :

- **Une main, un animal qui gigote.** La pesée se fait sur la balance de cuisine, le cochon
  posé dessus, le téléphone dans l'autre main. Une main est occupée. Le pouce est le seul
  pointeur.
- **Debout, dans la cuisine ou la salle de bain**, lumière variable, parfois de nuit.
- **En état de souci.** Quand on ouvre l'app après une perte de poids, on n'est pas en
  train de flâner : on cherche un chiffre, une date, une photo, et on veut repartir.
- **Pas de triage médical.** Le propriétaire pèse déjà à la main et connaît son animal.
  L'app tient le registre ; elle ne dit jamais « c'est grave » ni « ce n'est rien ».

## 3. Ce que les gens font déjà sans l'app

- Ils pèsent à la main sur une balance de cuisine et notent les grammes dans Notes, WhatsApp
  ou un carnet.
- Ils comptent les jours depuis la dernière coupe de griffes « à peu près ».
- Ils prennent des photos « avant / après » dans la galerie, sans date de symptôme.
- Ils gardent les factures du véto dans une pochette.

Conséquence produit : Wheekly doit être **plus rapide que Notes** pour une pesée, et
**plus fiable que la mémoire** pour une échéance. Toute friction ajoutée pour « faire joli »
est une régression.

## 4. Objectifs

1. **Enregistrer une pesée en moins de 10 secondes**, sans clavier qui cache le champ,
   sans ambiguity sur « pour quel cochon ».
2. **Répondre à « qu'est-ce qui a besoin de moi maintenant ? » en un écran**, sans trier
   ni interpréter.
3. **Montrer une tendance, pas un verdict.** Une courbe et un écart en grammes ; le
   jugement revient au propriétaire et au véto.
4. **Rendre la latence calme.** « 32 jours de retard » est un fait, pas une alarme.
5. **Tenir dans la poche** : lisible à 360 px de large, en plein soleil comme dans le noir,
   avec des cibles de 48 px minimum.

## 5. Anti-objectifs (non négociables)

- **Pas de triage médical.** Aucun score de gravité, aucun « appelez le vétérinaire
  immédiatement » généré par l'app, aucun diagnostic. Le seul texte de ce type est un
  renvoi fixe et prudent vers le véto, décidé par le produit.
- **Pas de gamification.** Pas de série (« 7 jours d'affilée ! »), pas de badges, pas de
  confettis, pas de score de « bonne santé », pas de classement entre cochons.
- **Pas de publicité, pas de compte, pas de cloud, pas de social.** Pas de partage, pas de
  fil, pas d'amis, pas de notifications push marketing.
- **Pas de gadget.** Pas de FAB central, pas de haptique décorative, pas de parallaxe,
  pas de son. Une animation ne sert qu'à expliquer un changement d'état.
- **Pas de dette visuelle.** Aucune couleur en dur hors des palettes, aucun composant
  « spécial » pour un seul écran.

## 6. Ton

- **Rassurant, jamais dramatique.** « Pico est 72 g plus léger qu'il y a deux semaines »
  plutôt que « ⚠️ PERTE DE POIDS CRITIQUE ».
- **Concret, jamais mignon.** On nomme le cochon, la date, les grammes. Pas de « petit
  bout de chou », pas d'emoji dans l'interface.
- **Bref.** Une phrase = une idée. Le texte explicatif est celui qu'on ne peut pas déduire
  de l'écran ; le reste est du bruit.
- **En anglais**, vouvoiement implicite, pas de jargon véto.
- **Honnête sur les limites** : « Wheekly keeps a record, not a diagnosis. »

## 7. Contraintes techniques figées

| Contrainte | Valeur | Conséquence design |
|---|---|---|
| Stack | JS vanilla, modules ES, **aucun build step** | Pas de Tailwind/shadcn/React/Motion/GSAP. CSS custom properties + classes. |
| CSP | `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` | Pas de CDN, pas de police distante, pas de style inline dans le HTML rendu. |
| Données | 100 % locales (IndexedDB + localStorage) | Pas de requête réseau, pas d'analytics. |
| Thème | 5 palettes + accent libre, tokens dans `js/palettes.js` | Toute nouvelle direction passe par les 28 tokens, jamais par des hex en dur. |
| Tactile | cible ≥ 48 × 48 px | Boutons 56–60 px, lignes 64–76 px, onglets ≥ 48 px de haut. |
| Texte | courant ≥ 16 px, contraste ≥ 4,5:1 | Labels 12–13 px en capitales autorisés ; toute phrase ≥ 16 px. |
| Mouvement | `prefers-reduced-motion` respecté | Transitions 120–180 ms, aucune boucle. |
| Poids | PWA hors-ligne, un seul fichier CSS | Une police = un woff2 auto-hébergé ; pas plus de deux familles. |

## 8. Surfaces par écran

Sept écrans, une surface primaire chacun (vocabulaire Surface-First, voir `01-audit.md`) :

| Écran | Surface primaire | Ce que ça implique |
|---|---|---|
| Today | **Operate** | La prochaine action domine ; pas de hero marketing, pas de grille de cartes égales. |
| Care | **Operate** | Liste actionnable, état visible par ligne, groupement par soin. |
| Weigh | **Operate** | Un champ, un cochon, un bouton ; le clavier ne doit rien cacher. |
| Pig | **Monitor** (poids) | Le chiffre et la tendance dominent ; le reste est secondaire. |
| Symptom dossier | **Monitor** | Chronologie datée, comparaison Day 0 / latest. |
| Vet | **Compare** (coûts) puis **Inspect** | Lignes alignées, total lisible, détail au tap. |
| Settings | **Configure** | Disclosure progressif, peu de décoration, état sélectionné net. |

## 9. Critères de réussite de la refonte

- Une pesée se fait sans scroller, champ visible clavier ouvert, à 360 px.
- L'écran Today montre **la** prochaine action au-dessus de la ligne de flottaison,
  et au maximum trois éléments secondaires avant le troupeau.
- Aucune phrase de l'interface sous 16 px ; aucun texte sous 4,5:1 ; aucune cible sous 48 px
  (vérifié par `node --test`, pas à l'œil).
- Les 5 palettes restent utilisables : aucune direction ne dépend d'une couleur précise.
- `prefers-reduced-motion` : aucune information portée par le mouvement seul.
- Les 64 tests existants restent verts, ou sont mis à jour avec une justification écrite
  (voir `RECOMMENDATION.md`, section tests).

## 10. Ce qu'on ne sait pas encore

Adam a signalé, sur son téléphone réel, que « l'espacement, la taille du texte et les
boutons ne sont pas bons », sans préciser. On ne conclut rien : la réponse est un
**réglage de densité** (Confortable / Compacte) plus une échelle typographique explicite,
pas un pari sur une taille unique. La densité est un choix utilisateur, pas une opinion
de designer.
