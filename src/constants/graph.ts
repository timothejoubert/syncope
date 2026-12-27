import type { Limits, MotionKey } from '~/constants/motions'
import { CHOICE_KEYS, keysOf, RANGE_KEYS, RANGES, type ChoiceKey, type RangeKey } from '~/constants/settings'
import type { SignalKey } from '~/constants/signals'

export const SOURCE_TYPES = { sound: 'Son', rhythm: 'Rythme', random: 'Aléatoire', alternate: 'Va-et-vient' }
export type SourceType = keyof typeof SOURCE_TYPES
export const SOURCE_TYPE_KEYS = keysOf(SOURCE_TYPES)

/** Sends one value from 0 to 1 to every input it is linked to. */
export type Source = { id: string } & (
    /** Sends 0 up to the low threshold, 1 from the high one. */
    | { type: 'sound', signal: SignalKey, thresholds: Limits, smoothing: number, every: number }
    /** Follows the beat of the music. */
    | { type: 'rhythm', beats: number, curve: CurveKey }
    | { type: 'alternate', seconds: number }
    /** `path` tells random sources apart: two of them never draw the same values. */
    | { type: 'random', seconds: number, path: number }
)

/** Seconds the level takes to fall. */
export const SMOOTHING = { min: 0, max: 3, step: 0.05 }
/** A sound source changes its choices once in this many triggers. */
export const EVERY = { min: 1, max: 32 }

/** Beats between two starts. A bar has four of them. */
export const CYCLES = [[1, '1 temps'], [2, '2 temps'], [4, '1 mesure'], [8, '2 mesures'], [16, '4 mesures'], [32, '1 phrase']] as const
/** `pulse` hits on the start then falls within a beat, `ramp` climbs until the next one, `sine` peaks halfway. */
export const CURVES = { pulse: 'Impulsion', ramp: 'Rampe', sine: 'Sinus' }
export type CurveKey = keyof typeof CURVES

export const THRESHOLDS = { min: 0, max: 1, step: 0.01 }
export const openThresholds = (): Limits => [THRESHOLDS.min, THRESHOLDS.max]

export const soundSource = (id: string, signal: SignalKey): Extract<Source, { type: 'sound' }> =>
    ({ id, type: 'sound', signal, thresholds: openThresholds(), smoothing: SMOOTHING.min, every: EVERY.min })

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

interface Effect {
    label: string
    choices: LinkKey[]
    inputs: MotionKey[]
    /** Settings that show the effect: their values when added, and zero without it. An effect with none is always there. */
    start?: Partial<Record<RangeKey, number>>
}

const effect = (settings: Effect) => settings

/** One node per part of the shader. */
export const EFFECTS = {
    pattern: effect({ label: 'Motif', choices: ['shape', 'grid'], inputs: ['density'] }),
    deformation: effect({ label: 'Déformation 1', choices: ['field', 'effect'], inputs: ['amount'], start: { amount: RANGES.amount.initial } }),
    deformation2: effect({ label: 'Déformation 2', choices: ['field2', 'effect2'], inputs: ['amount2'], start: { amount2: RANGES.amount.initial } }),
    // Changes the zones of both deformations: it shows nothing without one.
    wave: effect({ label: 'Onde', choices: [], inputs: ['wave'] }),
    motion: effect({ label: 'Mouvement', choices: [], inputs: ['speed'] }),
    color: effect({ label: 'Couleur', choices: ['palette'], inputs: ['gradient'] }),
    matter: effect({ label: 'Matière', choices: [], inputs: ['grain', 'dither'] }),
    glitch: effect({ label: 'Parasites', choices: [], inputs: ['glitch'], start: { glitch: 0.5 } }),
    flash: effect({ label: 'Flash', choices: [], inputs: ['flash'], start: { flash: 0.3 } }),
}
export type EffectKey = keyof typeof EFFECTS
export const targetsOf = (key: EffectKey): TargetKey[] => [...EFFECTS[key].choices, ...EFFECTS[key].inputs]
export const EFFECT_KEYS = keysOf(EFFECTS)
/** Tells apart settings with the same name in two nodes. */
export const effectOf = (key: TargetKey) => EFFECT_KEYS.find(effect => targetsOf(effect).includes(key))

/** Random sources made from a setting reuse its position as path, so new ones start after. */
export const FIRST_FREE_PATH = RANGE_KEYS.length

export interface Position { x: number, y: number }
