import { keysOf } from '~/constants/settings'

interface Level {
    label: string
    /** Smallest peak treated as sound: high bands carry less energy. */
    quietest: number
}

const signal = (settings: Level) => settings

/** Read from the spectrum. */
export const LEVELS = {
    bass: signal({ label: 'Basses', quietest: 0.12 }),
    mid: signal({ label: 'Médiums', quietest: 0.08 }),
    treble: signal({ label: 'Aigus', quietest: 0.04 }),
    volume: signal({ label: 'Volume', quietest: 0.06 }),
    onset: signal({ label: 'Attaques', quietest: 0.015 }),
}

export type LevelKey = keyof typeof LEVELS
export const LEVEL_KEYS = keysOf(LEVELS)

/** Recognised hit by hit. Same keys as beatsense. */
export const DRUMS = {
    kick: { label: 'Grosse caisse' },
    snare: { label: 'Caisse claire' },
    clap: { label: 'Clap' },
    hat: { label: 'Charleston' },
}
export type DrumKey = keyof typeof DRUMS
export const DRUM_KEYS = keysOf(DRUMS)

export const SIGNALS = { ...LEVELS, ...DRUMS }
export type SignalKey = keyof typeof SIGNALS
export const SIGNAL_KEYS = keysOf(SIGNALS)

export type SignalLevels = Record<SignalKey, number>
export const silence = (): SignalLevels => ({ bass: 0, mid: 0, treble: 0, volume: 0, onset: 0, kick: 0, snare: 0, clap: 0, hat: 0 })

export const GROUPS = ['bass', 'mid', 'treble'] as const

/** What the signals listen to, in hertz. */
export interface Frequencies {
    /** Where the basses end, then where the mids end. */
    splits: [number, number]
    onset: typeof GROUPS[number] | 'volume'
}

export const DEFAULT_FREQUENCIES: Frequencies = { splits: [300, 3000], onset: 'volume' }

/** Everything that is listened to. */
export const SPECTRUM = { min: 30, max: 12000 }
export const SPLITS = { min: 60, max: 10000 }
/** Smallest ratio between the two splits: a narrower group would hold almost no sound. */
export const SPLIT_RATIO = 1.25
