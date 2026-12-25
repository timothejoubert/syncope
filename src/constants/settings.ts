import { PALETTES, type Palette } from '~/constants/palettes'

// Single description of every setting: controls, random draws, sound mapping,
// saved sessions and shader constants all derive from it.

// The shader reads each option as its position in the list (`SHAPE_TAPER`, `SHAPE_LINE`…).
export const CHOICES = {
    shape: {
        label: 'Forme',
        options: { taper: 'Triangle effilé', line: 'Trait', circle: 'Cercle', arc: 'Quart d’arc', band: 'Bande' },
    },
    grid: {
        label: 'Trame',
        options: { columns: 'Colonnes', square: 'Grille', staggered: 'Quinconce', rings: 'Concentrique' },
    },
    field: {
        label: 'Champ',
        options: { waves: 'Ondes', noise: 'Bruit', radial: 'Radial' },
    },
    effect: {
        label: 'Effet',
        options: { shift: 'Décalage', length: 'Longueur', thickness: 'Épaisseur', rotation: 'Rotation', vanish: 'Disparition' },
    },
} as const

export interface Range {
    label: string
    /** Panel tab that holds the control. */
    tab: 'image' | 'matter'
    min: number
    max: number
    step: number
    initial: number
    /** Limits of the random draw that tend to look good. Without them the setting starts fixed. */
    spread?: readonly [number, number]
    /** Above 1, the random draw favours low values. */
    bias?: number
}

const range = (settings: Range) => settings

export const RANGES = {
    density: range({ label: 'Densité', tab: 'image', min: 6, max: 60, step: 1, initial: 26, spread: [8, 48], bias: 1.6 }),
    amount: range({ label: 'Force du champ', tab: 'image', min: 0, max: 1, step: 0.01, initial: 0.7, spread: [0.4, 1] }),
    gradient: range({ label: 'Dégradé', tab: 'matter', min: 0, max: 1, step: 0.01, initial: 0.85, spread: [0.5, 1] }),
    grain: range({ label: 'Grain', tab: 'matter', min: 0, max: 1, step: 0.01, initial: 0.55, spread: [0.2, 1] }),
    dither: range({ label: 'Tramage', tab: 'matter', min: 0, max: 1, step: 0.01, initial: 0, spread: [0, 1] }),
    glitch: range({ label: 'Parasites', tab: 'matter', min: 0, max: 1, step: 0.01, initial: 0, spread: [0, 0.7], bias: 4 }),
    flash: range({ label: 'Flash', tab: 'matter', min: 0, max: 1, step: 0.01, initial: 0 }),
    speed: range({ label: 'Vitesse', tab: 'image', min: 0, max: 3, step: 0.05, initial: 1, spread: [0.3, 1.5] }),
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
    palette: PALETTES.blue,
    seed: 1.7,
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].initial])) as Record<RangeKey, number>,
}
