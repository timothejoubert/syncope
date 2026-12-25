import { keysOf, RANGE_KEYS, type RangeKey } from '~/constants/settings'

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

/** `wave` is the pulse that travels outwards from the centre of the image. */
export type RouteKey = 'wave' | RangeKey
export const ROUTE_KEYS: RouteKey[] = ['wave', ...RANGE_KEYS]

export interface Route {
    signal: SignalKey | null
    /** From -1 to 1, or from 0 to 1 for the wave. */
    strength: number
}
export type Routes = Record<RouteKey, Route>

export const minStrength = (key: RouteKey) => key === 'wave' ? 0 : -1

export const defaultRoutes = (): Routes => ({
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, { signal: null, strength: 0.5 }])) as Record<RangeKey, Route>,
    wave: { signal: 'bass', strength: 1 },
    grain: { signal: 'treble', strength: 0.4 },
})
