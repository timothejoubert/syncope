# Syncope

Outil web de création d'images génératives, réactif au son. Premier usage :
créer une image ; la projection en direct vient après.

Conventions : `~/Documents/websites/TIM/home/docs/front-conventions.md`, plus
`nuxt-conventions.md` pour l'organisation, appliquée sans Nuxt.
Règles des projets perso : `~/Documents/websites/TIM/home/docs/personal-projects.md`.

## Stack

Vue 3 + Vite + TypeScript, sans serveur. Même outillage que `fontimate`.
Cible Baseline : *Widely available*, avec WebGL2.

## Organisation

- `src/constants/settings.ts` : **description unique des réglages**. Les
  contrôles, le hasard, le mappage, la session et les constantes du shader en
  découlent. Ajouter un curseur ou une option commence ici, puis dans
  `src/engine/pattern.frag`.
- `src/engine/` : dessine des réglages dans un canvas, sans rien savoir de Vue.
  Un seul contexte WebGL sert tous les canvas.
- `src/utils/track-signals.ts` : spectre → cinq signaux de 0 à 1 (fonctions pures).
- `src/composables/use-detection.ts` : tempo, mesures, sections et drops, avec
  `src/vendor/beatsense/` (copie compilée, ne pas la modifier ; voir son
  README). `realtime-bpm-analyzer` ne sert qu'à contrôler le tempo.
- `src/composables/use-playback.ts` : l'horloge. Publie une `frame` que la
  scène, les graphiques et les jauges dessinent.
- `src/utils/parse-session.ts` : relit une session enregistrée en gardant ce
  qui est valide. Renommer une clé de réglage casse les rendus enregistrés :
  convertir l'ancienne ici.

Interface en français seulement, sans i18n : les textes sont dans les
composants et les constantes.

## Commandes

`pnpm dev`, `pnpm build`, `pnpm lint` / `pnpm lint-fix`, `pnpm typecheck`,
`pnpm test` (`test/unit/`).

## Spécificités

- `docs/prototype/` : planche de références et premier essai, archivés. Ne pas
  les faire évoluer. Ses images appartiennent à leurs auteurs : elles seraient
  visibles sur GitHub si le repo devient public.
- Le même réglage doit donner la même image : l'ordre des options et le calcul
  du shader font partie du format enregistré.
- TypeScript reste en 6.0 tant que typescript-eslint ne supporte pas TS 7.
- `main` est la seule branche ; ne jamais push sans demande.
