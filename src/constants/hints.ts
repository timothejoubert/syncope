import type { CurveKey, TargetKey } from '~/constants/graph'
import type { Settings } from '~/constants/settings'
import type { SignalKey } from '~/constants/signals'

const ZONES = 'La carte des zones fortes et faibles de l’image. L’action dit lesquelles sont déformées'
const FORCE = 'Selon l’action : la distance du décalage, l’ampleur de la transformation, ou le nombre de formes touchées. Négatif ne se voit qu’au-dessus de 0,4'

/** Short explanations shown on hover. The words are those of GLOSSARY.md. */
export const TARGET_HINTS: Record<TargetKey, string> = {
    shape: 'Le dessin répété dans chaque cellule',
    grid: 'La façon dont les formes se répartissent dans l’image',
    density: 'La finesse du motif : plus elle est haute, plus les cellules sont petites et nombreuses',
    palette: 'Les trois couleurs de l’image : fond, milieu et encre',
    gradient: 'Le passage progressif d’une couleur à l’autre dans une forme',
    field: ZONES,
    effect: 'Ce que la déformation fait aux cellules, à la forme ou à l’affichage',
    amount: FORCE,
    field2: ZONES,
    effect2: 'Ce que la déformation fait aux cellules, à la forme ou à l’affichage',
    amount2: FORCE,
    wave: 'Modifie les zones des deux déformations, du centre vers les bords, en suivant une source. Une source haute rend les zones fortes, une source basse les affaiblit',
    speed: 'L’allure de tout ce qui bouge seul : les zones, l’onde et les parasites',
    grain: 'Le bruit fin ajouté aux couleurs',
    dither: 'Le rendu des nuances par des points plus ou moins serrés',
    glitch: 'Des bandes horizontales décalées, comme sur un signal vidéo abîmé',
    flash: 'L’image envahie par la couleur Encre, la troisième de la palette',
}

export const SIGNAL_HINTS: Record<SignalKey, string> = {
    bass: 'Basses : le niveau des sons graves, comme la grosse caisse ou la basse',
    mid: 'Médiums : le niveau des sons du milieu, comme la voix ou la guitare',
    treble: 'Aigus : le niveau des sons aigus, comme les cymbales',
    volume: 'Volume : le niveau de tout le son',
    onset: 'Attaques : réagit quand un son démarre, pas quand il dure',
    kick: 'Grosse caisse : réagit à chaque coup grave et court, le « boum »',
    snare: 'Caisse claire : réagit à chaque coup sec, le « tchac »',
    clap: 'Clap : réagit à chaque claquement de mains',
    hat: 'Charleston : réagit à chaque coup de cymbale aigu, le « tss »',
}

export const CURVE_HINTS: Record<CurveKey, string> = {
    pulse: 'Impulsion : frappe au début du cycle, puis retombe en un temps',
    ramp: 'Rampe : monte pendant tout le cycle, puis retombe d’un coup',
    sine: 'Sinus : monte puis redescend en douceur, au plus haut au milieu du cycle',
}

export const ACTION_HINTS: Record<Settings['effect'], string> = {
    shift: 'Décalage : fait glisser les cellules, en les étirant ou en les resserrant. Plus marqué là où la zone est forte',
    length: 'Longueur : raccourcit la forme là où la zone est faible',
    thickness: 'Épaisseur : amincit la forme là où la zone est faible',
    size: 'Taille : réduit la forme là où la zone est faible',
    rotation: 'Rotation : tourne la forme là où la zone est faible. En Colonnes et en Rayons, change aussi les proportions des cellules',
    tilt: 'Inclinaison : penche la forme là où la zone est faible. Elle déborde sur la cellule voisine',
    negative: 'Négatif : échange les couleurs de la forme et du fond là où la zone est faible',
    vanish: 'Disparition : masque les formes là où la zone est faible, avec un bord irrégulier',
}
