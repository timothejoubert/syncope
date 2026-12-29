# Syncope : interface et presets

Syncope est une seule app, un **atelier**, où Timothé règle l'image et sa
réaction au son, puis enregistre le tout dans un **preset**. Un preset ne décrit
pas une image mais un comportement : ce qui est fixe, ce qui peut varier et
entre quelles bornes, ce que pilote le son, et ce qui change à la phrase, au
drop, au changement d'ambiance et au silence. Le plein écran montre l'image
sans les réglages. À terme, la V1 sert de fond d'écran de soirée : on choisit
un preset, et Syncope improvise dedans en écoutant la musique.

Bilan de la session de questions du 2026-12-25. La première étape (atelier,
presets, plages, palettes, flash, plein écran) est construite ; les réactions,
les transitions et Simuler ne le sont pas encore.

## Termes

Termes d'origine de cette session. `GLOSSARY.md` fait foi depuis.

- **Atelier** : l'app avec tous ses réglages, où l'on teste des règles et
  compose des presets. *Éviter : éditeur, playground.*
- **Plein écran** : l'image seule, sans les réglages. *Éviter : mode Soirée,
  lecteur.*
- **Soirée** : l'usage visé pour la V1, pas un mode de l'app. *Éviter : mode
  Soirée.*
- **Preset** : l'ensemble des règles qui définissent un comportement visuel et
  sa réaction au son. *Éviter : rendu, thème.*
- **Plage** : le mini et le maxi entre lesquels Syncope peut faire varier un
  réglage. Sans plage, un réglage est fixe. *Éviter : verrou, dérive.*
- **Mappage** : le lien immédiat entre un signal sonore et un réglage, avec une
  plage d'action. *Éviter : routing.*
- **Réaction** : ce qui change à un moment musical (phrase, drop, changement
  d'ambiance, silence). *Éviter : événement, trigger.*
- **Simuler** : déclencher une réaction à la main, sans musique. *Éviter :
  tester, preview.*

## Pourquoi

Le prototype a validé l'idée, mais son interface est une longue colonne et un
« rendu retenu » n'enregistre qu'une image. Timothé veut passer du temps à
itérer sur le cadrage de l'outil : les choix graphiques, puis les paramètres
disponibles, puis le mappage du son. L'atelier sert à « voir ce qui marche, ce
qu'on ajuste, définir ensemble les presets qui enregistrent l'ensemble des
règles ». La V1 figée servira de « fond d'écran interactif dans une soirée entre
copains ».

## Décisions structurantes

### Syncope se dirige seul

Sans personne au clavier, l'affichage s'adapte complètement à la musique :
formes et couleurs changent avec le tempo, un drop ou un changement de style.

Écarté : l'enchaînement d'une sélection de rendus validés. Il protégeait des
images ratées, mais pour Timothé « il n'y a pas vraiment de mauvais rendu ».

### L'atelier sert à composer des presets

Les règles proposées sont des hypothèses à essayer, pas des choix figés.
Le mappage manuel reste, et sert à définir les presets.

Écarté : un atelier qui ne règle que les limites d'une improvisation unique.

### Un preset contient tout le comportement

| Partie | Expérience | Justesse technique | Risque | Coût |
|---|---|---|---|---|
| **Image et matière** | good | good | good | – |
| **Son : mappage et réactivité** | good | good | good | – |
| **Réactions** | good | good | mixed | – |
| **Transitions** | good | good | good | – |

Les quatre parties sont retenues. Une image seule est un preset où rien ne
varie. Point faible : la forme des réactions va évoluer, donc les premiers
presets devront être convertis.

### Un réglage est fixe, ou ouvert en plage

| Option | Expérience | Justesse technique | Risque | Coût |
|---|---|---|---|---|
| **Fixe ou plage** | good | good | good | – |
| Valeur et verrou | good | mixed | mixed | – |
| Valeur et dérive | mixed | good | good | – |

Pour les formes, trames, champs, effets et palettes, l'équivalent d'une plage
est la liste des options autorisées. Hasard ne tire que dans ce qui est permis.

- Valeur et verrou, écarté : un réglage déverrouillé irait partout, sans pouvoir
  dire « entre 0,3 et 0,6 ».
- Valeur et dérive, écarté : un écart en pourcentage ne se lit pas directement.

Prix accepté : un curseur à deux poignées, plus chargé qu'un curseur simple.

### Les presets sont des fichiers du repo

| Option | Expérience | Justesse technique | Risque | Coût |
|---|---|---|---|---|
| Navigateur, avec copier-coller | good | good | mixed | good |
| **Écriture directe dans le repo** | good | mixed | good | good |
| Base en ligne, avec un compte | mixed | good | mixed | poor |

En local, le bouton Enregistrer écrit un fichier. Il est lisible aussitôt par un
agent, et git garde l'historique.

- Copier-coller, écarté : trop lourd quand on itère beaucoup.
- Base en ligne, écartée : un serveur et un compte pour un seul utilisateur.

Limite acceptée : l'écriture demande le serveur de développement. Une fois en
ligne, l'app lit les presets sans pouvoir en enregistrer.

### Les réactions se règlent dans une grille à cocher

| Option | Expérience | Justesse technique | Risque | Coût |
|---|---|---|---|---|
| **Grille à cocher** | good | good | good | – |
| Intensité par moment | good | mixed | mixed | – |
| Actions précises | mixed | good | good | – |

Pour chaque moment (phrase, drop, changement d'ambiance, silence), on coche ce
qui est retiré au sort dans sa plage, puis on choisit la transition : coupe
nette, fondu, ou dissolution par le tramage. La plage dit jusqu'où, la case dit
quand. Le battement reste géré par le mappage.

- Intensité par moment, écartée : on ne sait plus ce qui va changer.
- Actions précises, écartées : long à remplir. Une plage étroite s'en approche.

## Choix courants

- **Écran** : l'ordinateur d'abord, avec un affichage qui s'adapte.
- **Interaction** : la musique seule. L'évolution vers un outil de mixage visuel
  vient plus tard.
- **Source** : le micro.
- **Une seule app**, sans second mode : le plein écran masque les réglages.
- **Utilisateur** : Timothé. Aucune échéance.
- **Panneau** (revu le 2026-12-25) : trois onglets, Affichage, Micro, Réactions.
  Chaque réglage d'Affichage a un mode : Fixe, Son, Aléatoire ou Va-et-vient. Presets, Hasard
  et Simuler restent visibles, et une touche masque le panneau. Un repère
  signale les curseurs pilotés par le son.
- **Simuler** : des boutons pour le battement (au tempo choisi), la phrase, le
  drop, le changement d'ambiance et le silence.
- **Un seul preset par soirée**, choisi au départ et assez large pour varier.
- **Flashs** : voulus et assumés, sans limite. Un réglage « Flash » dans
  Matière, reliable aux attaques, sans avertissement au lancement.
- **Couleurs** : des palettes composées dans l'atelier, un fond et deux couleurs.
- **Style de l'interface** : neutre et discret, noir ou gris très sombre, la
  couleur seulement dans l'image.

## Ordre de construction

1. **L'atelier** : onglets, presets en fichiers, plages, palettes, style neutre,
   plein écran. Les sept rendus retenus deviennent les premiers presets, sans
   plage.
2. **Une session graphique à deux** : formes, matière, contrastes de taille et
   zones de vide.
3. **Les réactions et les transitions**, réglées avec Simuler.
4. **La détection au micro** : tempo, phrase, drop, ambiance, silence.

En parallèle de la première étape, un essai de détection directement dans l'app,
pour ne pas découvrir ses limites à la fin. Il s'appuie sur beatsense
(`src/vendor/beatsense/`), pas sur un détecteur fait maison : son auteur mesure
un score de drop (F1) de 0,35 au micro d'ordinateur simulé, contre 0,06 pour ses
anciennes règles fixes. L'ambiance reste à faire.

## Faits vérifiés

- La session du navigateur enregistre déjà les réglages, le mappage et la
  réactivité, et relit une session abîmée sans planter (`parse-session.ts`).
- Les curseurs, le hasard et le mappage découlent d'une seule description
  (`src/constants/settings.ts`), où les plages pourront s'appuyer.
- Le son n'a été testé qu'avec des bips artificiels, jamais avec de la musique.

## Risques

- **La détection au micro** est l'inconnue principale. Le tempo est exact sur des
  rythmes artificiels, à vérifier sur de vrais morceaux. Des drops seront ratés
  ou inventés : un faux drop doit rester beau, un drop raté ne doit pas figer
  l'image. Le genre musical est peu fiable. D'où l'ambiance (calme ou intense, sombre ou brillante) à
  la place du style.
- **La monotonie** : un seul preset doit tenir toute une soirée.
- **La photosensibilité** : des flashs rapides peuvent déclencher une crise. Le
  choix est assumé, sans limite ni avertissement : à garder en tête selon les
  invités, et à revoir si l'outil est ouvert à d'autres.
- **Le format des presets** changera avec les réactions : numéroter les versions
  dès le premier fichier.

## Reporté

- **Import d'un son, lecteur, générateur de musique** : à rouvrir si le micro
  rend les comparaisons trop difficiles.
- **Plusieurs presets selon l'ambiance** : à rouvrir avec trois bons presets et
  une détection fiable.
- **Mixage visuel en direct** : à rouvrir après une première vraie soirée. Les
  boutons Simuler en seraient la base.

## Points ouverts

Aucun.
