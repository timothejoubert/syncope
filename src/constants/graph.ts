import { MODES, type Limits, type MotionKey } from '~/constants/motions'
import { CHOICE_KEYS, keysOf, RANGE_KEYS, RANGES, type ChoiceKey } from '~/constants/settings'
import type { SignalKey } from '~/constants/signals'

export const SOURCE_TYPES = { sound: 'Son', random: 'Aléatoire', alternate: 'Va-et-vient' }
export type SourceType = keyof typeof SOURCE_TYPES
export const SOURCE_TYPE_KEYS = keysOf(SOURCE_TYPES)

/** Sends one value from 0 to 1 to every input it is linked to. */
export type Source = { id: string } & (
    /** Sends 0 up to the low threshold, 1 from the high one. */
    | { type: 'sound', signal: SignalKey, thresholds: Limits }
    | { type: 'alternate', seconds: number }
    /** `path` tells random sources apart: two of them never draw the same values. */
    | { type: 'random', seconds: number, path: number }
)

export const THRESHOLDS = { min: 0, max: 1, step: 0.01 }
export const openThresholds = (): Limits => [THRESHOLDS.min, THRESHOLDS.max]

export interface Part {
    /** Id of the source. */
    source: string
    /** Share in the mix, next to the other parts. */
    weight: number
    /** The source at zero then counts as full. */
    isInverted: boolean
}
export const WEIGHTS = { min: 0.05, max: 1, step: 0.05 }

/** Mixes the values of its sources, then sweeps the limits with the result. */
export interface Input {
    limits: Limits
    /** At least one. */
    parts: Part[]
}

/** `null` means not linked: the setting keeps its own value. */
export type Inputs = Record<MotionKey, Input | null>

/** Settings with a list of options: a source moves them from one to another. */
export type LinkKey = ChoiceKey | 'palette'
export const LINK_KEYS: LinkKey[] = [...CHOICE_KEYS, 'palette']

/** Ids of the sources that change each choice. The allowed options are in `variations`. */
export type Links = Record<LinkKey, string[]>

/** Everything a cable can reach. */
export type TargetKey = MotionKey | LinkKey

export interface Cable { key: TargetKey, source: string }
export const isLinkKey = (key: TargetKey): key is LinkKey => (LINK_KEYS as TargetKey[]).includes(key)

/** What a choice does without a source. */
export const CHOICE_MODES = { fixed: MODES.fixed, shuffle: 'Bouton Hasard' }

interface Effect {
    label: string
    choices: LinkKey[]
    inputs: MotionKey[]
    /** Value of its settings when added. Without it, the image needs the effect: it cannot be removed. */
    start?: number
}

const effect = (settings: Effect) => settings

export const EFFECTS = {
    pattern: effect({ label: 'Motif', choices: ['shape', 'grid'], inputs: ['density', 'speed'] }),
    color: effect({ label: 'Couleur', choices: ['palette'], inputs: ['gradient'] }),
    // The wave travels through the field: it shows nothing without a deformation.
    deformation: effect({ label: 'Déformation', choices: ['field', 'effect'], inputs: ['amount', 'wave'], start: RANGES.amount.initial }),
    grain: effect({ label: 'Grain', choices: [], inputs: ['grain'], start: RANGES.grain.initial }),
    dither: effect({ label: 'Tramage', choices: [], inputs: ['dither'], start: 1 }),
    glitch: effect({ label: 'Parasites', choices: [], inputs: ['glitch'], start: 0.5 }),
    flash: effect({ label: 'Flash', choices: [], inputs: ['flash'], start: 0.3 }),
}
export type EffectKey = keyof typeof EFFECTS
export const targetsOf = (key: EffectKey): TargetKey[] => [...EFFECTS[key].choices, ...EFFECTS[key].inputs]
export const EFFECT_KEYS = keysOf(EFFECTS)

/** Random sources made from a setting reuse its position as path, so new ones start after. */
export const FIRST_FREE_PATH = RANGE_KEYS.length

export interface Position { x: number, y: number }
