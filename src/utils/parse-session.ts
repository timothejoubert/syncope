import { PALETTES, type Palette } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, DEFAULT_SETTINGS, RANGE_KEYS, RANGES, type Settings } from '~/constants/settings'
import { createRoute, defaultRoutes, ROUTE_KEYS, ROUTE_RANGES, SIGNALS, type Routes, type SignalKey } from '~/constants/signals'
import { clamp } from '~/utils/clamp'
import { holding, openVariations, withPalette, type Limits, type Variations } from '~/utils/variations'

/** Everything a preset stores: the image, what may vary, and how it follows the sound. */
export interface Session {
    version: 3
    label: string
    settings: Settings
    variations: Variations
    /** Palettes composed by hand and kept for later. */
    palettes: Palette[]
    routes: Routes
    /** From 0, soft, to 1, nervous. */
    reactivity: number
}

const record = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const number = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback

function parseLimits(value: unknown, { min, max }: { min: number, max: number }): Limits | undefined {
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

function parseSettings(value: unknown): Settings {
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
    } as Settings
}

/** `null` means fixed. A missing or invalid entry takes the default, and the current value is always allowed. */
function parseVariations(value: unknown, settings: Settings): Variations {
    const source = record(value)
    const open = openVariations()
    const choices = CHOICE_KEYS.map((key) => {
        if (source[key] === null) return [key, null]
        const options = list(source[key]).filter(option => typeof option === 'string' && Object.hasOwn(CHOICES[key].options, option))
        return [key, [...new Set([...(options.length ? options : open[key] ?? []), settings[key]])]]
    })
    const ranges = RANGE_KEYS.map((key) => {
        if (source[key] === null) return [key, null]
        const limits = parseLimits(source[key], RANGES[key]) ?? open[key]
        return [key, limits && holding(limits, settings[key])]
    })
    const palettes = list(source.palette).filter(isPalette)
    return {
        ...Object.fromEntries([...choices, ...ranges]),
        palette: source.palette === null ? null : withPalette(palettes.length ? palettes : open.palette ?? [], settings.palette),
    } as Variations
}

/** `null` means the sound leaves it alone. */
function parseRoutes(value: unknown, settings: Settings): Routes {
    const source = record(value)
    const routes = defaultRoutes()
    for (const key of ROUTE_KEYS) {
        if (!Object.hasOwn(source, key)) continue
        const { signal, limits, isInverted, strength } = record(source[key])
        if (typeof signal !== 'string' || !Object.hasOwn(SIGNALS, signal)) {
            routes[key] = null
            continue
        }
        const swept = parseLimits(limits, ROUTE_RANGES[key])
        routes[key] = swept
            ? { signal: signal as SignalKey, limits: swept, isInverted: isInverted === true }
            // Before version 3, the sound pushed the setting away from its value by a strength.
            : createRoute(key, signal as SignalKey, key === 'wave' ? 0 : settings[key], number(strength, key === 'wave' ? 0 : -1, 1, 0.5))
    }
    return routes
}

/** Accepts anything and keeps what is valid, so a preset saved by an older version still opens. */
export function parseSession(value: unknown): Session {
    const source = record(value)
    const settings = parseSettings(source.settings)
    return {
        version: 3,
        label: typeof source.label === 'string' ? source.label : '',
        settings,
        variations: parseVariations(source.variations, settings),
        palettes: list(source.palettes).filter(isPalette),
        routes: parseRoutes(source.routes, settings),
        reactivity: number(source.reactivity, 0, 1, 0.5),
    }
}
