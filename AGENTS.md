# Syncope

Outil web de création d'images génératives, réactif au son. Premier usage :
créer une image ; la projection en direct vient après. L'outil se règle sur
ordinateur : sur petit écran, il suffit que rien ne casse.

Conventions : `~/Documents/websites/TIM/home/docs/front-conventions.md`, plus
`nuxt-conventions.md` pour l'organisation, appliquée sans Nuxt.
Règles des projets perso : `~/Documents/websites/TIM/home/docs/personal-projects.md`.

Vocabulaire : `GLOSSARY.md`. S'y tenir dans l'interface, la documentation et les
réponses ; le mettre à jour dès qu'un terme change.

## Interface en nodes

L'ancienne interface à panneau, avec ses presets, est archivée sur la branche
`panel`. Les mouvements sont un
graphe (session version 6, `src/constants/graph.ts`) : des sources envoient une
valeur de 0 à 1 aux entrées des effets, et chaque entrée garde ses limites.
Plusieurs sources sur une entrée se mélangent en moyenne pondérée, donc les
limites tiennent toujours ; sur un choix, chacune déclenche un changement.
Ondes et déformations sont multiples, jusqu'à `MAX_COUNT` de chaque (limite du
shader) : leurs réglages portent l'id du node (`deformation-2.field`), et `nameOf`
en donne la description. Une onde ne se relie qu'à l'entrée Onde d'une
déformation, qui n'en reçoit qu'une (`waves`, `canLink`). Le shader applique les
déformations par étape (Cellules, Forme, Affichage), puis par numéro.
Un lien se fait en tirant un câble, ou en choisissant ses deux bouts l'un après
l'autre (clic ou Entrée, `src/composables/use-linking.ts`) : c'est le seul accès
au clavier.
Les noms affichés diffèrent parfois des clés (`grid` = Disposition, `field` =
Zones, `effect` = Action) : les clés sont dans les presets, ne pas les renommer.
`src/utils/parse-graph.ts` convertit les presets de `panel` et des versions précédentes ; l'inverse n'existe
pas. Les
réactions, les sections et les drops ne sont pas branchés. Vue Flow gère déplacement et
câbles ; `src/composables/use-graph.ts` porte les changements du graphe.

## Interface et code

Pendant la conception, l'interface reflète la structure du code : un node par bloc
du shader, et une option qui n'agit pas comme les autres se distingue à l'écran
(groupe, node à part, explication). Elle sera simplifiée quand l'UX sera
finalisée, pas avant.

## Stack

Vue 3 + Vite + TypeScript, sans serveur. Même outillage que `fontimate`.
Cible Baseline : *Widely available*, avec WebGL2.

## Organisation

- `src/constants/settings.ts` : **description unique des réglages**. Les
  contrôles, le hasard, les mouvements, les presets et les constantes du shader en
  découlent. Ajouter un curseur ou une option commence ici, puis dans
  `src/engine/pattern.frag`.
- `src/engine/` : dessine des réglages dans un canvas, sans rien savoir de Vue.
  Un seul contexte WebGL sert tous les canvas.
- `src/utils/track-signals.ts` : spectre → cinq signaux de 0 à 1 (fonctions pures).
  Deux analyses du son : une fine pour les groupes, une rapide pour les attaques.
- `src/composables/use-frequencies.ts` : limites entre basses, médiums et aigus, et
  ce qu'écoutent les attaques. Gardées dans le navigateur, pas dans les presets :
  elles dépendent de la musique et de la pièce.
- `src/constants/hints.ts` : les explications au survol. Les garder accordées avec
  `GLOSSARY.md`.
- `src/composables/use-music.ts` : ce que beatsense reconnaît dans la musique : le
  tempo des sources Rythme, détecté ou tapé, et les coups de batterie des sources
  Son. N'écoute que si une source en a besoin. `src/utils/beat-clock.ts` compte les
  temps seule et se recale sur la musique. La détection trouve le tempo, mais se
  place souvent à contretemps ou sur un autre temps de la mesure : taper à partir
  du premier temps fixe la place, et elle ne fait plus qu'ajuster.
- `src/composables/use-detection.ts` : tempo, mesures, sections et drops, avec
  `src/vendor/beatsense/` (copie compilée, ne pas la modifier ; voir son
  README). `realtime-bpm-analyzer` ne sert qu'à contrôler le tempo.
- `src/composables/use-playback.ts` : l'horloge. Publie une `frame` que la
  scène, les graphiques et les jauges dessinent.
- `presets/*.json` : un preset par fichier : image, options
  des choix reliés, palettes, mouvements, réactivité. En développement, « Enregistrer » y écrit
  (`vite/presets.ts`) ; en production, la liste est en lecture seule. Supprimer
  un preset = supprimer son fichier. `presets/order.txt` garde leur ordre, un nom
  de fichier par ligne ; ceux qui n'y sont pas viennent à la fin.
- `src/utils/modulate.ts` : calcule ce qu'envoie chaque source, puis la valeur
  affichée. Un réglage relié ignore sa propre valeur ; le tirage dépend de la
  graine, donc un même preset redonne la même image.
- `src/utils/track-conditions.ts` : choisit la plage en service de chaque entrée,
  celle de sa première condition vraie ou la sienne. La source continue de faire
  bouger la valeur dedans. Une condition lit ce qu'envoie une source, même sans
  câble, ou l'option affichée d'un choix. Donner des conditions aux choix pourrait
  créer des boucles : lire alors leur option d'avant les conditions.
- `src/utils/without-disabled.ts` : le graphe sans ses nodes désactivés, que lisent
  l'horloge et les vignettes. L'interface, elle, lit la session complète.
- `src/utils/track-choices.ts` : les choix et la palette ne suivent pas une valeur.
  Leur source les fait passer à une autre option permise : à chaque trajet, ou à
  chaque coup de son. L'option affichée n'est jamais écrite dans la session.
- `src/utils/random-settings.ts` : Hasard tire tous les réglages des effets
  présents, sur toute leur étendue. Câbles, limites et options restent ; un
  réglage relié suit sa source.
- `src/utils/variations.ts` : les options que parcourt la source d'un choix ou
  de la palette. `null` = sans source.
- `src/utils/parse-session.ts` : relit un preset ou la session du navigateur en
  gardant ce qui est valide. Renommer une clé casse les presets enregistrés :
  convertir l'ancienne ici.
- `src/composables/use-shortcuts.ts` : raccourcis d'une lettre, déclarés dans
  `src/app.vue`. Les flèches gauche et droite n'y sont pas : elles changent de
  preset en plein écran seulement, car ailleurs elles déplacent curseurs et nodes.

Interface en français seulement, sans i18n : les textes sont dans les
composants et les constantes.

L'interface reste en gris neutres : la couleur appartient à l'image.

## Commandes

`pnpm dev`, `pnpm build`, `pnpm lint` / `pnpm lint-fix`, `pnpm typecheck`,
`pnpm test` (`test/unit/`).

## Spécificités

- `docs/prototype/` : planche de références et premier essai, archivés. Ne pas
  les faire évoluer. Ses images appartiennent à leurs auteurs, crédités dans la
  page ; le repo est public et Timothé a choisi de les y laisser.
- Le même réglage doit donner la même image : l'ordre des options et le calcul
  du shader font partie du format enregistré.
- TypeScript reste en 6.0 tant que typescript-eslint ne supporte pas TS 7.
- `main` est la seule branche ; ne jamais push sans demande.
