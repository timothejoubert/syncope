import { PALETTES, type PaletteKey } from '~/constants/palettes'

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
    min: number
    max: number
    step: number
    initial: number
    /** Draws a value that tends to look good, given a source of numbers from 0 to 1. */
    draw: (random: () => number) => number
}

const range = (settings: Range) => settings

export const RANGES = {
    density: range({ label: 'Densité', min: 6, max: 60, step: 1, initial: 26, draw: random => Math.round(8 + random() ** 1.6 * 40) }),
    amount: range({ label: 'Force du champ', min: 0, max: 1, step: 0.01, initial: 0.7, draw: random => 0.4 + random() * 0.6 }),
    gradient: range({ label: 'Dégradé', min: 0, max: 1, step: 0.01, initial: 0.85, draw: random => 0.5 + random() * 0.5 }),
    grain: range({ label: 'Grain', min: 0, max: 1, step: 0.01, initial: 0.55, draw: random => 0.2 + random() * 0.8 }),
    dither: range({ label: 'Tramage', min: 0, max: 1, step: 0.01, initial: 0, draw: random => [0, 0, 0.5, 1][Math.floor(random() * 4)] ?? 0 }),
    glitch: range({ label: 'Parasites', min: 0, max: 1, step: 0.01, initial: 0, draw: random => random() < 0.3 ? random() * 0.7 : 0 }),
    speed: range({ label: 'Vitesse', min: 0, max: 3, step: 0.05, initial: 1, draw: random => 0.3 + random() * 1.2 }),
}

export type ChoiceKey = keyof typeof CHOICES
export type RangeKey = keyof typeof RANGES

export type Settings
    = { [K in ChoiceKey]: keyof typeof CHOICES[K]['options'] }
        & Record<RangeKey, number>
        & { palette: PaletteKey, seed: number }

export const SEED_MAX = 20

export const keysOf = <T extends object>(source: T) => Object.keys(source) as (keyof T)[]

export const CHOICE_KEYS = keysOf(CHOICES)
export const RANGE_KEYS = keysOf(RANGES)

export const DEFAULT_SETTINGS: Settings = {
    shape: 'taper',
    grid: 'columns',
    field: 'waves',
    effect: 'shift',
    palette: 'blue',
    seed: 1.7,
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].initial])) as Record<RangeKey, number>,
}

export const isPalette = (value: unknown): value is PaletteKey => typeof value === 'string' && Object.hasOwn(PALETTES, value)
