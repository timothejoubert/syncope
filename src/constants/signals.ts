import { keysOf } from '~/constants/settings'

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
