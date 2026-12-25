import { keysOf, RANGES, type RangeKey } from '~/constants/settings'
import { clamp } from '~/utils/clamp'
import type { Limits } from '~/utils/variations'

interface Signal {
    label: string
    /** Hertz. */
    band: readonly [number, number]
    /** Smallest peak treated as sound: high bands carry less energy. */
    quietest: number
}

const signal = (settings: Signal) => settings

export const SIGNALS = {
    bass: signal({ label: 'Basses', band: [30, 300], quietest: 0.12 }),
    mid: signal({ label: 'Médiums', band: [300, 3000], quietest: 0.08 }),
    treble: signal({ label: 'Aigus', band: [3000, 12000], quietest: 0.04 }),
    volume: signal({ label: 'Volume', band: [30, 12000], quietest: 0.06 }),
    onset: signal({ label: 'Attaques', band: [30, 12000], quietest: 0.015 }),
}

export type SignalKey = keyof typeof SIGNALS
export const SIGNAL_KEYS = keysOf(SIGNALS)

export type SignalLevels = Record<SignalKey, number>
export const silence = (): SignalLevels => ({ bass: 0, mid: 0, treble: 0, volume: 0, onset: 0 })

/** What sound can drive. `wave` is the pulse that travels outwards from the centre of the image. */
export const ROUTE_RANGES = {
    wave: { label: 'Onde depuis le centre', min: 0, max: 1, step: 0.05 },
    ...RANGES,
}
export type RouteKey = keyof typeof ROUTE_RANGES
export const ROUTE_KEYS = keysOf(ROUTE_RANGES)

export interface Route {
    signal: SignalKey
    /** What the sound sweeps through, from silence to full level. */
    limits: Limits
    /** Silence then sits at the high limit. */
    isInverted: boolean
}
export type Routes = Record<RouteKey, Route | null>

/** Sweeps from `start` over a share of the whole range, downwards when negative. By default, half of it towards the roomier side. */
export function createRoute(key: RouteKey, signal: SignalKey, start: number, share?: number): Route {
    const { min, max, step } = ROUTE_RANGES[key]
    const reach = share ?? (start > (min + max) / 2 ? -0.5 : 0.5)
    const steps = Math.round((start + reach * (max - min)) / step)
    // Decimal steps leave noise such as 0.9500000000000001.
    const end = clamp(Number((steps * step).toFixed(2)), min, max)
    return { signal, limits: end < start ? [end, start] : [start, end], isInverted: reach < 0 }
}

export const defaultRoutes = (): Routes => ({
    ...Object.fromEntries(ROUTE_KEYS.map(key => [key, null])) as Record<RangeKey, null>,
    wave: createRoute('wave', 'bass', 0, 1),
    grain: createRoute('grain', 'treble', RANGES.grain.initial, 0.4),
})
