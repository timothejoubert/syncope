import { MOTION_RANGES, type Limits } from '~/constants/motions'
import { CHOICE_KEYS, choiceOf, keysOf, MAX_COUNT, nameOf, RANGE_KEYS, rangeOf, SHARED_RANGES, type ChoiceKey, type ChoiceName, type DeformationId, type Range, type RangeKey, type RangeName, type WaveId } from '~/constants/settings'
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

/** While true, its limits replace those of the input. */
export type Condition = { id: string, limits: Limits } & (
    /** Compares what a source sends. The source needs no cable to the input. */
    | { source: string, isBelow: boolean, threshold: number }
    | { choice: ChoiceKey, option: string, isNot: boolean }
)
/** Seconds it takes to go from some limits to others. */
export const FADES = { min: 0, max: 3, step: 0.1, initial: 0.3 }

/** Mixes the values of its sources, then sweeps the limits with the result. */
export interface Input {
    limits: Limits
    /** At least one. */
    parts: Part[]
    /** The first true one applies. */
    conditions?: Condition[]
    fade?: number
}

/** Values that a source moves. The level is what a wave carries. */
export type MotionKey = RangeKey | `${WaveId}.level`
export const isLevel = (key: TargetKey): key is `${WaveId}.level` => nameOf(key) === 'level'
export const motionOf = (key: MotionKey): Range => isLevel(key) ? { ...MOTION_RANGES.wave, group: 'pattern', initial: 0 } : rangeOf(key)

/** `null` means not linked: the setting keeps its own value. */
export type Inputs = Record<MotionKey, Input | null>

/** Settings with a list of options: a source moves them from one to another. */
export type LinkKey = ChoiceKey | 'palette'
const LINKS: string[] = [...CHOICE_KEYS, 'palette']
export const isLinkKey = (key: TargetKey): key is LinkKey => LINKS.includes(nameOf(key))

/** Ids of the sources that change each choice. The allowed options are in `variations`. */
export type Links = Record<LinkKey, string[]>

/** Where a deformation receives a wave. */
export type WaveKey = `${DeformationId}.wave`
export const isWaveKey = (key: TargetKey): key is WaveKey => nameOf(key) === 'wave'
/** The wave that each deformation receives, if any. */
export type Waves = Partial<Record<DeformationId, WaveId>>

/** Everything a cable can reach. */
export type TargetKey = MotionKey | LinkKey | WaveKey

/** `source` is the id of a source, or of a wave towards a deformation. */
export interface Cable { key: TargetKey, source: string }

type SharedRange = typeof SHARED_RANGES[number]

interface Effect {
    label: string
    /** In the order the shader uses them. */
    settings: (ChoiceName | RangeName | 'palette' | 'wave' | 'level')[]
    /** Settings that show the effect: their values when added, and zero without it. An effect with none is always there. */
    start?: Partial<Record<SharedRange, number>>
    /** Each one added has its own settings, after its id: `deformation-2.field`. */
    isMultiple?: boolean
}

const effect = (settings: Effect) => settings

/** One node per part of the shader. */
export const EFFECTS = {
    pattern: effect({ label: 'Motif', settings: ['shape', 'grid', 'density'] }),
    wave: effect({ label: 'Onde', settings: ['level'], isMultiple: true }),
    deformation: effect({ label: 'Déformation', settings: ['field', 'wave', 'effect', 'amount'], isMultiple: true }),
    motion: effect({ label: 'Mouvement', settings: ['speed'] }),
    color: effect({ label: 'Couleur', settings: ['palette', 'gradient'] }),
    matter: effect({ label: 'Matière', settings: ['grain', 'dither'] }),
    glitch: effect({ label: 'Parasites', settings: ['glitch'], start: { glitch: 0.5 } }),
    flash: effect({ label: 'Flash', settings: ['flash'], start: { flash: 0.3 } }),
}
export type EffectType = keyof typeof EFFECTS
export const EFFECT_TYPES = keysOf(EFFECTS)
/** What a deformation added by hand starts with: something else than the first one. */
export const NEW_DEFORMATION = { field: 'noise', effect: 'size', amount: 0.7 } as const

/** Id of a node. */
export type EffectId = Exclude<EffectType, 'wave' | 'deformation'> | WaveId | DeformationId
export const typeOf = (id: EffectId) => id.split('-')[0] as EffectType
export const isDeformation = (id: string): id is DeformationId => id.startsWith('deformation-')
export const isWave = (id: string): id is WaveId => id.startsWith('wave-')
const rankOf = (id: EffectId) => Number(id.split('-')[1] ?? 0)

export function isEffectId(value: unknown): value is EffectId {
    if (typeof value !== 'string') return false
    const [type = '', rank] = value.split('-')
    if (!Object.hasOwn(EFFECTS, type)) return false
    if (!EFFECTS[type as EffectType].isMultiple) return value === type
    return value === `${type}-${Number(rank)}` && Number.isInteger(Number(rank)) && Number(rank) >= 1 && Number(rank) <= MAX_COUNT
}

export const effectLabel = (id: EffectId) => EFFECTS[typeOf(id)].isMultiple ? `${EFFECTS[typeOf(id)].label} ${rankOf(id)}` : EFFECTS[typeOf(id)].label
export const isRemovable = (id: EffectId) => !!EFFECTS[typeOf(id)].isMultiple || !!EFFECTS[typeOf(id)].start
/** Without a pattern or colours, there is no image. */
export const canDisable = (id: string) => id !== 'pattern' && id !== 'color'
export const targetsOf = (id: EffectId) => EFFECTS[typeOf(id)].settings.map(name => EFFECTS[typeOf(id)].isMultiple ? `${id}.${name}` : name) as TargetKey[]
export const nodeOf = (key: TargetKey) => (key.includes('.') ? key.slice(0, key.indexOf('.')) : EFFECT_TYPES.find(type => (EFFECTS[type].settings as string[]).includes(key))) as EffectId

/** In the order of the shader, which the layout follows. */
export const sortEffects = (ids: EffectId[]) =>
    [...new Set(ids)].sort((a, b) => EFFECT_TYPES.indexOf(typeOf(a)) - EFFECT_TYPES.indexOf(typeOf(b)) || rankOf(a) - rankOf(b))

export const settingLabel = (key: TargetKey) => key === 'palette' ? 'Palette' : isWaveKey(key) ? 'Onde' : isLinkKey(key) ? choiceOf(key as ChoiceKey).label : motionOf(key).label

/** A wave only goes to a deformation, which takes nothing else there. */
export const canLink = ({ key, source }: Cable) => isWaveKey(key) === isWave(source)

/** Random sources made from a setting reuse its position as path, so new ones start after. */
export const FIRST_FREE_PATH = RANGE_KEYS.length

export interface Position { x: number, y: number }
