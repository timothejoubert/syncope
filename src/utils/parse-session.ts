import { defaultMotions, MOTION_KEYS, MOTION_RANGES, reachFrom, SECONDS, type Limits, type Motion, type MotionKey, type Motions } from '~/constants/motions'
import { PALETTES, type Palette } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, DEFAULT_SETTINGS, RANGE_KEYS, RANGES, type FlatSettings } from '~/constants/settings'
import { SIGNALS, type SignalKey } from '~/constants/signals'
import { clamp } from '~/utils/clamp'
import { openVariations, withPalette, type FlatVariations } from '~/utils/variations'

/** A preset before the graph: the image, what random draws may pick, and how it moves. */
export interface Session {
    version: 4
    label: string
    settings: FlatSettings
    variations: FlatVariations
    /** Palettes composed by hand and kept for later. */
    palettes: Palette[]
    motions: Motions
    /** From 0, soft, to 1, nervous. */
    reactivity: number
}

export const record = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
export const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const number = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback

export function parseLimits(value: unknown, { min, max }: { min: number, max: number }): Limits | undefined {
    const [low, high] = list(value)
    if (typeof low === 'number' && typeof high === 'number' && low <= high) return [clamp(low, min, max), clamp(high, min, max)]
}

const isPalette = (value: unknown): value is Palette =>
    Array.isArray(value) && value.length === 3 && value.every(color => typeof color === 'string' && /^#[\da-f]{6}$/i.test(color))

function parsePalette(value: unknown): Palette {
    if (isPalette(value)) return value
    // Version 1 stored the key of a built-in palette.
    if (typeof value === 'string' && Object.hasOwn(PALETTES, value)) return PALETTES[value as keyof typeof PALETTES]
    return DEFAULT_SETTINGS.palette
}

export function parseSettings(value: unknown): FlatSettings {
    const source = record(value)
    const choices = CHOICE_KEYS.map((key) => {
        const option = source[key]
        return [key, typeof option === 'string' && Object.hasOwn(CHOICES[key].options, option) ? option : DEFAULT_SETTINGS[key]]
    })
    const ranges = RANGE_KEYS.map(key => [key, number(source[key], RANGES[key].min, RANGES[key].max, DEFAULT_SETTINGS[key])])
    return {
        ...Object.fromEntries([...choices, ...ranges]),
        palette: parsePalette(source.palette),
        seed: number(source.seed, 0, Number.MAX_SAFE_INTEGER, DEFAULT_SETTINGS.seed),
    } as FlatSettings
}

/** A missing or invalid entry takes the default, and the current value is always allowed. */
export function parseVariations(value: unknown, settings: FlatSettings): FlatVariations {
    const source = record(value)
    const open = openVariations()
    const choices = CHOICE_KEYS.map((key) => {
        if (source[key] === null) return [key, null]
        const options = list(source[key]).filter(option => typeof option === 'string' && Object.hasOwn(CHOICES[key].options, option))
        return [key, [...new Set([...(options.length ? options : open[key] ?? []), settings[key]])]]
    })
    const palettes = list(source.palette).filter(isPalette)
    return {
        ...Object.fromEntries(choices),
        palette: source.palette === null ? null : withPalette(palettes.length ? palettes : open.palette ?? [], settings.palette),
    } as FlatVariations
}

function parseMotion(key: MotionKey, value: unknown, start: number): Motion | null {
    const { mode, signal, limits, isInverted, seconds, strength } = record(value)
    const swept = parseLimits(limits, MOTION_RANGES[key])
    if (mode === 'sound' && typeof signal === 'string' && Object.hasOwn(SIGNALS, signal)) {
        return {
            mode,
            signal: signal as SignalKey,
            // Version 2 stored a strength that pushed the setting away from its value.
            ...swept ? { limits: swept, isInverted: isInverted === true } : reachFrom(key, start, number(strength, key === 'wave' ? 0 : -1, 1, 0.5)),
        }
    }
    if (key !== 'wave' && (mode === 'random' || mode === 'alternate')) {
        return { mode, limits: swept ?? reachFrom(key, start).limits, seconds: number(seconds, SECONDS.min, SECONDS.max, SECONDS.initial) }
    }
    return null
}

/** Before version 4, sound lived in `routes` and the limits of random draws in `variations`. */
function olderMotions({ routes, variations }: Record<string, unknown>) {
    const mapped = record(routes)
    const drawn = record(variations)
    const motions: Record<string, unknown> = {}
    for (const key of MOTION_KEYS) {
        const route = record(mapped[key])
        if (route.signal) motions[key] = { ...route, mode: 'sound' }
        else if (Array.isArray(drawn[key])) motions[key] = { mode: 'random', limits: drawn[key] }
        else if (Object.hasOwn(mapped, key)) motions[key] = null
    }
    return motions
}

function parseMotions(value: unknown, settings: FlatSettings): Motions {
    const source = record(value)
    const parsed = MOTION_KEYS.filter(key => Object.hasOwn(source, key))
        .map(key => [key, parseMotion(key, source[key], key === 'wave' ? 0 : settings[key])])
    return { ...defaultMotions(), ...Object.fromEntries(parsed) }
}

/** Accepts anything and keeps what is valid, so a preset saved by an older version still opens. */
export function parseSession(value: unknown): Session {
    const source = record(value)
    const settings = parseSettings(source.settings)
    return {
        version: 4,
        label: typeof source.label === 'string' ? source.label : '',
        settings,
        variations: parseVariations(source.variations, settings),
        palettes: list(source.palettes).filter(isPalette),
        motions: parseMotions(source.motions ?? olderMotions(source), settings),
        reactivity: number(source.reactivity, 0, 1, 0.5),
    }
}
