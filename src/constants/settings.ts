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
}

export type ChoiceName = keyof typeof CHOICES
export type RangeName = keyof typeof RANGES

/** With a single deformation, as presets were before version 6. */
export type FlatSettings
    = { [K in ChoiceName]: keyof typeof CHOICES[K]['options'] }
        & Record<RangeName, number>
        & { palette: Palette, seed: number }

/** The shader needs a limit. */
export const MAX_COUNT = 8
export type DeformationId = `deformation-${number}`
export type WaveId = `wave-${number}`

/** Settings that each deformation has. Elsewhere, there is one of each. */
type Own = 'field' | 'effect' | 'amount'
export type ChoiceKey = Exclude<ChoiceName, Own> | `${DeformationId}.field` | `${DeformationId}.effect`
export type RangeKey = Exclude<RangeName, Own> | `${DeformationId}.amount`

export type Settings
    = Omit<FlatSettings, Own>
        & { [K in `${DeformationId}.field`]: FlatSettings['field'] }
        & { [K in `${DeformationId}.effect`]: FlatSettings['effect'] }
        & { [K in `${DeformationId}.amount`]: number }

/** What a setting is, whichever node holds it: `deformation-2.field` is a `field`. */
export const nameOf = (key: string) => key.slice(key.indexOf('.') + 1)
export const choiceOf = (key: ChoiceKey) => CHOICES[nameOf(key) as ChoiceName]
export const rangeOf = (key: RangeKey) => RANGES[nameOf(key) as RangeName]

/** In the order they apply. */
export const deformationsOf = (settings: Settings) =>
    keysOf(settings).filter(key => key.endsWith('.field')).map(key => key.slice(0, key.indexOf('.')) as DeformationId).sort()

export const SEED_MAX = 20

export const keysOf = <T extends object>(source: T) => Object.keys(source) as (keyof T)[]

export const CHOICE_KEYS = keysOf(CHOICES)
export const RANGE_KEYS = keysOf(RANGES)
const OWN: string[] = ['field', 'effect', 'amount'] satisfies Own[]
export const SHARED_CHOICES = CHOICE_KEYS.filter((key): key is Exclude<ChoiceName, Own> => !OWN.includes(key))
export const SHARED_RANGES = RANGE_KEYS.filter((key): key is Exclude<RangeName, Own> => !OWN.includes(key))

export const DEFAULT_SETTINGS: FlatSettings = {
    shape: 'taper',
    grid: 'columns',
    field: 'waves',
    effect: 'shift',
    palette: PALETTES.blue,
    seed: 1.7,
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].initial])) as Record<RangeName, number>,
}
