# Syncope

Un outil qui génère des images à partir de formes simples, répétées et
déformées, et qui réagissent au son. Ces termes servent dans l'interface, la
documentation et les échanges.

## Interface

**Preset** :
Un comportement enregistré : une image, ce qui la fait bouger et comment.
_À éviter_ : thème, rendu

**Node** :
Un bloc de l'interface, qui contient soit une source, soit un effet.
_À éviter_ : module, carte

**Source** :
Un node qui envoie en continu une valeur de 0 à 1. Quatre types : Son, Rythme,
Aléatoire et Va-et-vient.
_À éviter_ : input, modificateur

**Effet** :
Un node qui regroupe les paramètres d'un même aspect de l'image.
_À éviter_ : filtre

**Désactivé** :
Se dit d'un node qui agit comme s'il n'était pas là, mais garde ses réglages et
ses câbles. Motif et Couleur ne se désactivent pas : sans eux, pas d'image.
_À éviter_ : masqué, coupé, muet

**Paramètre** :
Une caractéristique de l'image que l'on peut régler ou relier. C'est soit une
valeur, soit un choix.
_À éviter_ : réglage, option

**Valeur** :
Un paramètre qui se règle au curseur, comme Densité ou Grain.

**Choix** :
Un paramètre qui prend une option dans une liste, comme Forme ou Palette.

**Option** :
Un des éléments d'un choix, comme Spirale pour Disposition.

**Câble** :
Le lien entre une source et un paramètre. Un paramètre peut en recevoir
plusieurs.
_À éviter_ : mappage, connexion, routing

**Plage** :
Le minimum et le maximum entre lesquels une valeur reliée se déplace.
_À éviter_ : limites, range

**Condition** :
Ce qui donne une autre plage à une valeur reliée tant qu'un test est vrai : une
source au-dessus ou en dessous d'un seuil, ou un choix sur une option. Elle
appartient à un seul paramètre. La première vraie, de haut en bas, est en
service.
_À éviter_ : règle, état

**Seuil** :
Ce à quoi une condition compare la source. À ne pas confondre avec les seuils
d'une source Son.

**Passage** :
Le nombre de secondes que met la plage à devenir celle d'une autre condition.
_À éviter_ : fondu, transition

**Part** :
Ce que pèse une source quand plusieurs sont reliées à la même valeur.
_À éviter_ : poids

**Inverser** :
Compter une source à l'envers : quand elle envoie 0, la valeur est au maximum de
sa plage.

**Hasard** :
Le tirage de tous les paramètres de l'image en une fois.
_À éviter_ : aléatoire, qui est une source

## Image

**Motif** :
La répétition d'une forme sur toute l'image.
_À éviter_ : pattern

**Forme** :
Le dessin répété dans chaque cellule.

**Cellule** :
L'emplacement d'une forme dans la disposition.

**Disposition** :
La façon dont les cellules se répartissent dans l'image.
_À éviter_ : trame, grille, qui est une option

**Densité** :
La finesse du motif : plus elle est haute, plus les cellules sont petites et
nombreuses.

**Déformation** :
Ce qui fait varier les formes d'un endroit à l'autre de l'image. Il peut y en
avoir plusieurs, chacune avec ses zones, son onde, son action et sa force.

**Zones** :
La carte des endroits forts et faibles de l'image. Décalage agit surtout là où la
zone est forte, les autres actions là où elle est faible.
_À éviter_ : champ

**Action** :
Ce que fait la déformation. Elle agit à l'un de trois moments, dans cet ordre :
sur les cellules (les décaler), sur la forme (la tourner, la réduire), ou sur
l'affichage (l'inverser, la masquer).
_À éviter_ : effet, qui est un node

**Force** :
L'ampleur de l'action.
_À éviter_ : amplitude

**Onde** :
Ce qui modifie les zones des déformations auxquelles elle est reliée, du centre
vers les bords. Seule, elle ne se voit pas. Une déformation n'en reçoit qu'une.
_À éviter_ : déformation

**Niveau** :
Ce que l'onde transporte, en suivant une source : haut, il rend les zones fortes ;
bas, il les affaiblit.

**Mouvement** :
Ce qui bouge seul dans l'image : les zones, les ondes et les parasites.

**Vitesse** :
L'allure du mouvement.
_À éviter_ : tempo, qui appartient à la musique

**Dégradé** :
Le passage progressif d'une couleur à l'autre dans une forme.

**Grain** :
Le bruit fin ajouté aux couleurs.

**Tramage** :
Le rendu des nuances par des points d'une seule couleur, plus ou moins serrés.
_À éviter_ : trame, dithering

**Parasites** :
Des bandes horizontales décalées, comme sur un signal vidéo abîmé.
_À éviter_ : glitch

**Flash** :
L'image envahie par la couleur Encre, la troisième de la palette.

## Son

**Signal** :
Ce qu'une source Son écoute : Basses, Médiums, Aigus, Volume, Attaques, ou un
élément de la batterie.
_À éviter_ : canal, piste

**Batterie** :
L'instrument, dont quatre éléments sont reconnus : grosse caisse (grave et
court), caisse claire (sec), clap (claquement de mains) et charleston (cymbale
aiguë).
_À éviter_ : kick, snare, hi-hat

**Coup** :
La frappe d'un élément de la batterie. La source envoie 1, puis redescend.
_À éviter_ : attaque, qui vaut pour tous les sons

**Spectre** :
La répartition du son selon les fréquences, à un instant donné.

**Fréquence** :
La hauteur d'un son, en hertz (Hz) : basse pour un son grave, haute pour un aigu.

**Groupe** :
Une partie du spectre : Basses, Médiums ou Aigus.
_À éviter_ : bande

**Volume** :
Le niveau de tout le spectre.

**Attaque** :
Le moment où un son démarre. Un son tenu n'en a qu'une, à son début.
_À éviter_ : coup, onset, transitoire

**Seuils** :
Le minimum et le maximum d'un signal : sous le premier, la source envoie 0 ;
au-dessus du second, elle envoie 1.
_À éviter_ : plage, qui appartient au paramètre

**Réactivité** :
La rapidité avec laquelle les signaux suivent le son.
_À éviter_ : sensibilité

**Lissage** :
Le nombre de secondes que met une source Son à redescendre. À 0, elle suit le
signal tel quel.
_À éviter_ : release, inertie

**Déclenchement** :
Le moment où une source fait passer un choix à une autre option. L'interface dit
« coup » pour toute source Son : le choix change tous les 4 coups, par exemple.
_À éviter_ : trigger, événement

## Durées et musique

**Durée** :
Le nombre de secondes que met une source Aléatoire ou Va-et-vient pour un
trajet.
_À éviter_ : temps, qui appartient à la musique

**Tempo** :
La vitesse de la musique, en battements par minute (BPM).
_À éviter_ : vitesse, qui appartient à l'image

**Temps** :
Un battement de la musique, celui sur lequel on tape du pied.
_À éviter_ : beat

**Cycle** :
Le nombre de temps entre deux départs d'une source Rythme.

**Courbe** :
Ce qu'envoie une source Rythme pendant un cycle : une impulsion, qui frappe au
départ et retombe en un temps ; une rampe, qui monte jusqu'au départ suivant ; un
sinus, qui culmine au milieu.

**Calage** :
Le placement du premier temps de la mesure, tapé à la main. Il l'emporte sur la
détection.
_À éviter_ : synchro

**Mesure** :
Un groupe de quatre temps.

**Phrase** :
Un groupe de huit mesures, au bout duquel la musique change souvent.

**Section** :
Une partie d'un morceau : intro, rythme installé, montée, break, drop ou fin.

**Montée** :
La section où la tension augmente avant un drop.
_À éviter_ : build-up

**Break** :
La section où le rythme se retire.

**Drop** :
Le retour brutal du rythme et des basses.
