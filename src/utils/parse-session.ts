import { CHOICE_KEYS, CHOICES, DEFAULT_SETTINGS, isPalette, RANGE_KEYS, RANGES, type Settings } from '~/constants/settings'
import { defaultRoutes, minStrength, ROUTE_KEYS, SIGNALS, type Routes, type SignalKey } from '~/constants/signals'
import { clamp } from '~/utils/clamp'

export interface Session {
    version: 1
    settings: Settings
    routes: Routes
    /** From 0, soft, to 1, nervous. */
    reactivity: number
}

const record = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
const number = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback

function parseSettings(value: unknown): Settings {
    const source = record(value)
    const choices = CHOICE_KEYS.map((key) => {
        const option = source[key]
        return [key, typeof option === 'string' && Object.hasOwn(CHOICES[key].options, option) ? option : DEFAULT_SETTINGS[key]]
    })
    const ranges = RANGE_KEYS.map(key => [key, number(source[key], RANGES[key].min, RANGES[key].max, DEFAULT_SETTINGS[key])])
    return {
        ...Object.fromEntries([...choices, ...ranges]),
        palette: isPalette(source.palette) ? source.palette : DEFAULT_SETTINGS.palette,
        seed: number(source.seed, 0, Number.MAX_SAFE_INTEGER, DEFAULT_SETTINGS.seed),
    } as Settings
}

function parseRoutes(value: unknown): Routes {
    const source = record(value)
    const routes = defaultRoutes()
    for (const key of ROUTE_KEYS) {
        if (!Object.hasOwn(source, key)) continue
        const { signal, strength } = record(source[key])
        routes[key] = {
            signal: typeof signal === 'string' && Object.hasOwn(SIGNALS, signal) ? signal as SignalKey : null,
            strength: number(strength, minStrength(key), 1, routes[key].strength),
        }
    }
    return routes
}

/** Accepts anything and keeps what is valid, so a render saved by an older version still opens. */
export function parseSession(value: unknown): Session {
    const source = record(value)
    return {
        version: 1,
        settings: parseSettings(source.settings),
        routes: parseRoutes(source.routes),
        reactivity: number(source.reactivity, 0, 1, 0.5),
    }
}
