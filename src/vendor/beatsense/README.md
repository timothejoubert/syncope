# beatsense (copie)

Analyse musicale en temps réel : tempo, mesures, phrases, sections et drops.
Code et modèles de Cody Douglass, licence MIT (`LICENSE`, crédits dans `NOTICE`).

- Source : <https://github.com/c0d3ster/Fractaleyez>, dossier `packages/beatsense`
- Version : commit `95feba2f186f1e6701a4bddd1aa1603437a57678`

Le paquet n'est pas publié sur npm. Ces fichiers sont sa version compilée, sans
modification hormis les liens vers les sourcemaps. Compiler ses sources avec le
`tsconfig` de Syncope les casse : elles dépendent de l'ancienne initialisation
des champs de classe.

Mettre à jour, depuis un clone de Fractaleyez :

```sh
pnpm install --filter beatsense --ignore-scripts
cd packages/beatsense && npx vitest run && npx tsup
```

Copier ensuite `index.js`, `index.d.ts`, `worklet.js` et `section-model-*.js`
depuis `dist/`, avec `LICENSE` et `NOTICE`.
