import { PALETTES, type Palette } from '~/constants/palettes'

// Single description of every setting: controls, random draws, motions,
// saved sessions and shader constants all derive from it.

const ZONES = { waves: 'Vagues', noise: 'Nuages', radial: 'Cercles', diagonal: 'Diagonales', interference: 'Interférences', blocks: 'Blocs' } as const
const ACTIONS = { shift: 'Décalage', length: 'Longueur', thickness: 'Épaisseur', size: 'Taille', rotation: 'Rotation', tilt: 'Inclinaison', negative: 'Négatif', vanish: 'Disparition' } as const
type Action = keyof typeof ACTIONS

/** The three moments when the shader applies an action, in its order. */
export const ACTION_STAGES: { label: string, options: Action[] }[] = [
    { label: 'Cellules', options: ['shift'] },
    { label: 'Forme', options: ['length', 'thickness', 'size', 'rotation', 'tilt'] },
    { label: 'Affichage', options: ['negative', 'vanish'] },
]

// The shader reads each option as its position in the list (`SHAPE_TAPER`, `SHAPE_LINE`…).
export const CHOICES = {
    shape: {
        label: 'Forme',
        options: { taper: 'Triangle effilé', line: 'Trait', circle: 'Cercle', arc: 'Quart d’arc', band: 'Plein', ring: 'Anneau', diamond: 'Losange', chevron: 'Chevron' },
    },
    grid: {
        label: 'Disposition',
        options: { columns: 'Colonnes', square: 'Grille', staggered: 'Quinconce', rings: 'Concentrique', spiral: 'Spirale', rays: 'Rayons', kaleidoscope: 'Kaléidoscope' },
    },
    field: {
        label: 'Zones',
        options: ZONES,
    },
    effect: {
        label: 'Action',
        options: ACTIONS,
    },
    // The second deformation. Numbered, since the first ones are in the presets.
    field2: {
        label: 'Zones',
        options: ZONES,
    },
    effect2: {
        label: 'Action',
        options: ACTIONS,
    },
} as const

export interface Range {
    label: string
    /** Group of the panel that holds the control. */
    group: 'pattern' | 'matter'
    min: number
    max: number
    step: number
    initial: number
}

const range = (settings: Range) => settings

export const RANGES = {
    density: range({ label: 'Densité', group: 'pattern', min: 6, max: 60, step: 1, initial: 26 }),
    amount: range({ label: 'Force', group: 'pattern', min: 0, max: 1, step: 0.01, initial: 0.7 }),
    gradient: range({ label: 'Dégradé', group: 'matter', min: 0, max: 1, step: 0.01, initial: 0.85 }),
    grain: range({ label: 'Grain', group: 'matter', min: 0, max: 1, step: 0.01, initial: 0.55 }),
    dither: range({ label: 'Tramage', group: 'matter', min: 0, max: 1, step: 0.01, initial: 0 }),
    glitch: range({ label: 'Parasites', group: 'matter', min: 0, max: 1, step: 0.01, initial: 0 }),
    flash: range({ label: 'Flash', group: 'matter', min: 0, max: 1, step: 0.01, initial: 0 }),
    speed: range({ label: 'Vitesse', group: 'pattern', min: 0, max: 3, step: 0.05, initial: 1 }),
    // Zero until its node is added.
    amount2: range({ label: 'Force', group: 'pattern', min: 0, max: 1, step: 0.01, initial: 0 }),
}

export type ChoiceKey = keyof typeof CHOICES
export type RangeKey = keyof typeof RANGES

export type Settings
    = { [K in ChoiceKey]: keyof typeof CHOICES[K]['options'] }
        & Record<RangeKey, number>
        & { palette: Palette, seed: number }

export const SEED_MAX = 20

export const keysOf = <T extends object>(source: T) => Object.keys(source) as (keyof T)[]

export const CHOICE_KEYS = keysOf(CHOICES)
export const RANGE_KEYS = keysOf(RANGES)

export const DEFAULT_SETTINGS: Settings = {
    shape: 'taper',
    grid: 'columns',
    field: 'waves',
    effect: 'shift',
    field2: 'noise',
    effect2: 'size',
    palette: PALETTES.blue,
    seed: 1.7,
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].initial])) as Record<RangeKey, number>,
}
