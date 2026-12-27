import { DEFAULT_FREQUENCIES, GROUPS, SPECTRUM, SPLIT_RATIO, SPLITS, type Frequencies, type SignalKey } from '~/constants/signals'
import { clamp } from '~/utils/clamp'

/** Range of each signal, in hertz. The groups touch, so no sound falls between them. */
export function bandsOf({ splits: [low, high], onset }: Frequencies): Record<SignalKey, [number, number]> {
    const { min, max } = SPECTRUM
    const bands = { bass: [min, low], mid: [low, high], treble: [high, max], volume: [min, max] } satisfies Record<string, [number, number]>
    return { ...bands, onset: bands[onset] } as Record<SignalKey, [number, number]>
}

/** Moves one split, which stops before the other one. */
export function moveSplit([low, high]: Frequencies['splits'], index: number, hertz: number): Frequencies['splits'] {
    return index === 0
        ? [clamp(Math.round(hertz), SPLITS.min, Math.floor(high / SPLIT_RATIO)), high]
        : [low, clamp(Math.round(hertz), Math.ceil(low * SPLIT_RATIO), SPLITS.max)]
}

/** Position on a log scale, closer to how pitch is heard, from 0 to 1. */
export const positionOf = (hertz: number) => Math.log(hertz / SPECTRUM.min) / Math.log(SPECTRUM.max / SPECTRUM.min)
export const hertzAt = (position: number) => SPECTRUM.min * (SPECTRUM.max / SPECTRUM.min) ** position

/** Reads what the browser kept, with the defaults for what is not usable. */
export function parseFrequencies(json: string): Frequencies {
    const { splits, onset } = DEFAULT_FREQUENCIES
    try {
        const stored = JSON.parse(json)
        const [low, high] = Array.isArray(stored?.splits) ? stored.splits.map(Number) : []
        const isUsable = low >= SPLITS.min && high <= SPLITS.max && high >= low * SPLIT_RATIO
        return {
            splits: isUsable ? [low, high] : [...splits],
            onset: [...GROUPS, 'volume'].includes(stored?.onset) ? stored.onset : onset,
        }
    }
    catch {
        return { splits: [...splits], onset }
    }
}
