import { CURVES, CYCLES, EFFECT_KEYS, EFFECTS, EVERY, LINK_KEYS, openThresholds, SMOOTHING, soundSource, THRESHOLDS, WEIGHTS, type CurveKey, type EffectKey, type Input, type Inputs, type Links, type Position, type Source } from '~/constants/graph'
import { MOTION_KEYS, MOTION_RANGES, SECONDS, type Motions } from '~/constants/motions'
import { keysOf, type Settings } from '~/constants/settings'
import { SIGNALS, type SignalKey } from '~/constants/signals'
import { list, number, parseLimits, parseSession, record, type Session } from '~/utils/parse-session'
import type { Variations } from '~/utils/variations'

/** A preset whose movements are a graph: sources linked to the inputs of effects. */
export interface GraphSession extends Omit<Session, 'version' | 'motions'> {
    version: 5
    sources: Source[]
    inputs: Inputs
    links: Links
    /** Effects placed on the graph. */
    effects: EffectKey[]
    /** By node id. Empty until the graph is laid out. */
    positions: Record<string, Position>
}

type Graph = Pick<GraphSession, 'sources' | 'inputs' | 'links' | 'effects' | 'positions'>

/** The wave and the speed were in the first deformation: their new nodes land under it. */
function splitDeformation(positions: Record<string, Position>) {
    const { deformation, wave, motion } = positions
    if (!deformation || wave || motion) return positions
    const { x, y } = deformation
    return { ...positions, wave: { x, y: y + 270 }, motion: { x, y: y + 430 } }
}

/** Effects the image needs, plus the ones that show or are linked. */
function usedEffects(settings: Settings, inputs: Inputs) {
    return EFFECT_KEYS.filter((key) => {
        const { start, inputs: own } = EFFECTS[key]
        return !start || own.some(input => inputs[input]) || keysOf(start).some(input => settings[input] > 0)
    })
}

/** One source per signal and per duration, since those moved together. Random settings each keep their own path. */
function fromMotions(settings: Settings, motions: Motions): Graph {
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
    })) as Inputs
    return { sources: [...sources.values()], inputs, links: noLinks(), effects: usedEffects(settings, inputs), positions: {} }
}

const noLinks = () => Object.fromEntries(LINK_KEYS.map(key => [key, []])) as unknown as Links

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

function parseStored(source: Record<string, unknown>, { settings, variations }: Pick<Session, 'settings' | 'variations'>): Graph {
    const sources = list(source.sources).map(parseSource).filter(entry => entry !== null)
    const isSource = (value: unknown): value is string => sources.some(({ id }) => id === value)
    const stored = record(source.inputs)
    const inputs = Object.fromEntries(MOTION_KEYS.map((key) => {
        const input = record(stored[key])
        const limits = parseLimits(input.limits, MOTION_RANGES[key])
        // An input had a single source at first, stored in its place.
        const parts = (Array.isArray(input.parts) ? input.parts : [input]).map(record).flatMap(({ source, weight, isInverted }) =>
            isSource(source) ? [{ source, weight: number(weight, WEIGHTS.min, WEIGHTS.max, WEIGHTS.max), isInverted: isInverted === true }] : [])
        return [key, limits && parts.length ? { limits, parts } : null]
    })) as Inputs
    const linked = record(source.links)
    const links = Object.fromEntries(LINK_KEYS.map((key) => {
        const ids = Array.isArray(linked[key]) ? linked[key] : [linked[key]]
        return [key, variations[key] ? ids.filter(isSource) : []]
    })) as unknown as Links
    const used = usedEffects(settings, inputs)
    const effects = list(source.effects)
    // Grain and dithering had a node each at first: laid out again, since the nodes changed size.
    const isCurrent = effects.includes('matter')
    const positions = Object.entries(isCurrent ? record(source.positions) : {}).flatMap(([id, value]) => {
        const { x, y } = record(value)
        return Number.isFinite(x) && Number.isFinite(y) ? [[id, { x, y }]] : []
    })
    return {
        sources,
        inputs,
        links,
        effects: EFFECT_KEYS.filter(key => used.includes(key) || effects.includes(key)),
        positions: splitDeformation(Object.fromEntries(positions)),
    }
}

/** Accepts anything, including presets saved before the graph. */
export function parseGraph(value: unknown): GraphSession {
    const { motions, ...session } = parseSession(value)
    const source = record(value)
    const graph = source.version === 5 ? parseStored(source, session) : fromMotions(session.settings, motions)
    // Options only serve the sources that go through them.
    const variations = Object.fromEntries(LINK_KEYS.map(key => [key, graph.links[key].length ? session.variations[key] : null])) as Variations
    return { ...session, ...graph, variations, version: 5 }
}
