import { canDisable, CURVES, CYCLES, EFFECT_TYPES, EFFECTS, EVERY, FADES, isDeformation, isEffectId, isLinkKey, isWave, isWaveKey, motionOf, openThresholds, SMOOTHING, sortEffects, soundSource, targetsOf, THRESHOLDS, typeOf, WEIGHTS, type Condition, type CurveKey, type EffectId, type Input, type Inputs, type LinkKey, type Links, type MotionKey, type Position, type Source, type TargetKey, type Waves } from '~/constants/graph'
import { MOTION_KEYS, SECONDS } from '~/constants/motions'
import { choiceOf, keysOf, type ChoiceKey, type DeformationId, type FlatSettings, type Settings } from '~/constants/settings'
import { SIGNALS, type SignalKey } from '~/constants/signals'
import { list, number, parseLimits, parseSession, parseSettings, parseVariations, record, type Session } from '~/utils/parse-session'
import type { FlatVariations, Variations } from '~/utils/variations'

/** A preset whose movements are a graph: sources linked to effects, directly or through waves. */
export interface GraphSession extends Pick<Session, 'label' | 'palettes' | 'reactivity'> {
    version: 6
    settings: Settings
    variations: Variations
    sources: Source[]
    inputs: Inputs
    links: Links
    waves: Waves
    /** Effects placed on the graph. */
    effects: EffectId[]
    /** Ids of the nodes that act as if they were not there. They keep their settings and cables. */
    disabled: string[]
    /** By node id. Empty until the graph is laid out. */
    positions: Record<string, Position>
}

type Raw = Record<string, unknown>

/** One source per signal and per duration, since those moved together. Random settings each keep their own path. */
function fromMotions({ settings, variations, motions }: Session): Raw {
    const sources = new Map<string, Source>()
    const inputs = Object.fromEntries(MOTION_KEYS.map((key): [string, Input | null] => {
        const motion = motions[key]
        if (!motion) return [key, null]
        let source: Source
        if (motion.mode === 'sound') source = soundSource(motion.signal, motion.signal)
        else if (motion.mode === 'alternate') source = { id: `alternate-${motion.seconds}`, type: 'alternate', seconds: motion.seconds }
        else source = { id: `random-${key}`, type: 'random', seconds: motion.seconds, path: MOTION_KEYS.indexOf(key) }
        sources.set(source.id, source)
        return [key, { limits: motion.limits, parts: [{ source: source.id, weight: WEIGHTS.max, isInverted: motion.mode === 'sound' && motion.isInverted }] }]
    }))
    return { settings, variations, sources: [...sources.values()], inputs }
}

const FORMER_SETTINGS: Record<string, TargetKey> = {
    field: 'deformation-1.field',
    effect: 'deformation-1.effect',
    amount: 'deformation-1.amount',
    field2: 'deformation-2.field',
    effect2: 'deformation-2.effect',
    amount2: 'deformation-2.amount',
    wave: 'wave-1.level',
}
const FORMER_NODES: Record<string, EffectId> = { deformation: 'deformation-1', deformation2: 'deformation-2', wave: 'wave-1' }
const rename = (value: unknown, names: Record<string, string>): Raw =>
    Object.fromEntries(Object.entries(record(value)).map(([key, entry]) => [names[key] ?? key, entry]))

/** The wave now comes before the deformations: it takes the place of the first one, which moves to its right. */
function makeRoomForWave(positions: Raw, hasWave: boolean): Raw {
    const first = record(positions['deformation-1'])
    if (typeof first.x !== 'number' || typeof first.y !== 'number') return positions
    const { x, y } = first
    const placed = { motion: { x, y: y + 270 }, ...positions }
    if (!hasWave) return placed
    const shifted = Object.entries(placed).filter(([id]) => isDeformation(id)).map(([id, position]) => [id, { ...record(position), x: Number(record(position).x) + 450 }])
    return { ...placed, 'wave-1': first, ...Object.fromEntries(shifted) }
}

/** Up to version 5, there was one wave for all deformations, and two of them at most. */
function fromSingleWave(source: Raw): Raw {
    const settings = rename(source.settings, FORMER_SETTINGS)
    const inputs = rename(source.inputs, FORMER_SETTINGS)
    const { amount } = parseSettings(source.settings)
    const former = list(source.effects)
    const hasWave = !!inputs['wave-1.level']
    const deformations = (['deformation-1', 'deformation-2'] as const).filter(id =>
        former.some(key => FORMER_NODES[String(key)] === id)
        || inputs[`${id}.amount`]
        || (id === 'deformation-1' ? amount : Number(settings[`${id}.amount`])) > 0)
    return {
        ...source,
        settings,
        inputs,
        variations: rename(source.variations, FORMER_SETTINGS),
        links: rename(source.links, FORMER_SETTINGS),
        waves: hasWave ? Object.fromEntries(deformations.map(id => [id, 'wave-1'])) : {},
        effects: [...former.filter(isEffectId), ...deformations, ...hasWave ? ['wave-1'] : []],
        // Grain and dithering had a node each at first: laid out again, since the nodes changed size.
        positions: former.includes('matter') ? makeRoomForWave(rename(source.positions, FORMER_NODES), hasWave) : {},
    }
}

function parseSource(value: unknown): Source | null {
    const { id, type, signal, thresholds, smoothing, every, beats, curve, seconds, path } = record(value)
    if (typeof id !== 'string') return null
    if (type === 'sound') {
        return {
            id,
            type,
            signal: typeof signal === 'string' && Object.hasOwn(SIGNALS, signal) ? signal as SignalKey : 'bass',
            thresholds: parseLimits(thresholds, THRESHOLDS) ?? openThresholds(),
            smoothing: number(smoothing, SMOOTHING.min, SMOOTHING.max, SMOOTHING.min),
            every: Math.round(number(every, EVERY.min, EVERY.max, EVERY.min)),
        }
    }
    if (type === 'rhythm') {
        return {
            id,
            type,
            beats: CYCLES.find(([length]) => length === beats)?.[0] ?? 1,
            curve: typeof curve === 'string' && Object.hasOwn(CURVES, curve) ? curve as CurveKey : 'pulse',
        }
    }
    const duration = number(seconds, SECONDS.min, SECONDS.max, SECONDS.initial)
    if (type === 'alternate') return { id, type, seconds: duration }
    if (type === 'random') return { id, type, seconds: duration, path: number(path, 0, Number.MAX_SAFE_INTEGER, 0) }
    return null
}

/** Drops a condition on something that is not on the graph. */
function parseCondition(id: string, value: unknown, key: MotionKey, isSource: (value: unknown) => value is string, isChoice: (value: unknown) => value is ChoiceKey): Condition | null {
    const { limits, source, isBelow, threshold, choice, option, isNot } = record(value)
    const parsed = parseLimits(limits, motionOf(key))
    if (!parsed) return null
    if (isSource(source)) return { id, limits: parsed, source, isBelow: isBelow === true, threshold: number(threshold, THRESHOLDS.min, THRESHOLDS.max, THRESHOLDS.max / 2) }
    if (isChoice(choice) && typeof option === 'string' && Object.hasOwn(choiceOf(choice).options, option)) return { id, limits: parsed, choice, option, isNot: isNot === true }
    return null
}

const OWN = ['field', 'effect', 'amount'] as const
const ownOf = (id: DeformationId, source: Raw) => Object.fromEntries(OWN.map(name => [name, source[`${id}.${name}`]]))

/** Names the settings of a deformation after it. */
const nest = (id: DeformationId, source: FlatSettings | Partial<FlatVariations>) =>
    Object.fromEntries(OWN.filter(name => Object.hasOwn(source, name)).map(name => [`${id}.${name}`, source[name as keyof typeof source]]))

const withoutOwn = (source: object) => Object.fromEntries(Object.entries(source).filter(([key]) => !(OWN as readonly string[]).includes(key)))

function parseStored(source: Raw): Omit<GraphSession, 'version' | 'label' | 'palettes' | 'reactivity'> {
    const sources = list(source.sources).map(parseSource).filter(entry => entry !== null)
    const isSource = (value: unknown): value is string => sources.some(({ id }) => id === value)
    const placed = list(source.effects).filter(isEffectId)
    const deformations = sortEffects(placed).filter(isDeformation)

    const shared = parseSettings(source.settings)
    const each = deformations.map(id => ({ id, settings: parseSettings(ownOf(id, record(source.settings))) }))
    const settings = Object.assign(withoutOwn(shared), ...each.map(({ id, settings }) => nest(id, settings))) as Settings
    const options = Object.assign(
        withoutOwn(parseVariations(source.variations, shared)),
        ...each.map(({ id, settings }) => nest(id, parseVariations(ownOf(id, record(source.variations)), settings))),
    ) as Variations

    // Effects with settings of their own only have them once placed. The others always do.
    const single = EFFECT_TYPES.filter(type => !EFFECTS[type].isMultiple) as EffectId[]
    const keys = sortEffects([...single, ...placed]).flatMap(targetsOf)
    const linkKeys = keys.filter(isLinkKey)
    const isChoice = (value: unknown): value is ChoiceKey => value !== 'palette' && linkKeys.some(key => key === value)
    const motionKeys = keys.filter((key): key is MotionKey => !isLinkKey(key) && !isWaveKey(key))

    const stored = record(source.inputs)
    const inputs = Object.fromEntries(motionKeys.map((key) => {
        const input = record(stored[key])
        const limits = parseLimits(input.limits, motionOf(key))
        // An input had a single source at first, stored in its place.
        const parts = (Array.isArray(input.parts) ? input.parts : [input]).map(record).flatMap(({ source, weight, isInverted }) =>
            isSource(source) ? [{ source, weight: number(weight, WEIGHTS.min, WEIGHTS.max, WEIGHTS.max), isInverted: isInverted === true }] : [])
        if (!limits || !parts.length) return [key, null]
        // Numbered again: an id only has to be unique within its input.
        const conditions = list(input.conditions).map((condition, i) => parseCondition(`condition-${i + 1}`, condition, key, isSource, isChoice)).filter(condition => condition !== null)
        return [key, { limits, parts, ...conditions.length && { conditions, fade: number(input.fade, FADES.min, FADES.max, FADES.initial) } }]
    })) as Inputs
    const linked = record(source.links)
    const links = Object.fromEntries(linkKeys.map((key) => {
        const ids = Array.isArray(linked[key]) ? linked[key] : [linked[key]]
        return [key, options[key] ? ids.filter(isSource) : []]
    })) as unknown as Links
    const received = record(source.waves)
    const waves = Object.fromEntries(deformations.flatMap((id) => {
        const wave = placed.find(other => isWave(other) && other === received[id])
        return wave ? [[id, wave]] : []
    })) as Waves

    // An effect that shows or is linked has to be there.
    const used = single.filter((id) => {
        const { start } = EFFECTS[typeOf(id)]
        return !start || keysOf(start).some(key => inputs[key] || settings[key] > 0)
    })
    const positions = Object.entries(record(source.positions)).flatMap(([id, value]) => {
        const { x, y } = record(value)
        return Number.isFinite(x) && Number.isFinite(y) ? [[id, { x, y }]] : []
    })
    const effects = sortEffects([...placed, ...used])
    return {
        settings,
        // Options only serve the sources that go through them.
        variations: Object.fromEntries(linkKeys.map((key: LinkKey) => [key, links[key]?.length ? options[key] : null])) as Variations,
        sources,
        inputs,
        links,
        waves,
        effects,
        disabled: [...new Set(list(source.disabled))].filter((id): id is string => isSource(id) || (isEffectId(id) && canDisable(id) && effects.includes(id))),
        positions: Object.fromEntries(positions),
    }
}

/** Accepts anything, including presets saved by an older version. */
export function parseGraph(value: unknown): GraphSession {
    const source = record(value)
    const session = parseSession(value)
    const { label, palettes, reactivity } = session
    let stored = source
    if (source.version !== 6) stored = fromSingleWave(source.version === 5 ? source : fromMotions(session))
    return { version: 6, label, palettes, reactivity, ...parseStored(stored) }
}
