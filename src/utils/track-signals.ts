import { LEVEL_KEYS, LEVELS, silence, type LevelKey } from '~/constants/signals'

export interface Spectrum {
    /** 0 to 255 each. */
    bins: Uint8Array
    hertzPerBin: number
}

/**
 * Turns successive spectrums into one level from 0 to 1 per signal. Drums stay at 0: they come from beatsense.
 * `fine` tells close pitches apart, `quick` tells when a sound starts: one spectrum cannot do both.
 */
export function createSignalTracker() {
    const floors = silence()
    const peaks = Object.fromEntries(LEVEL_KEYS.map(key => [key, LEVELS[key].quietest])) as Record<LevelKey, number>
    let previous: Uint8Array | undefined

    return (fine: Spectrum, quick: Spectrum, bands: Record<LevelKey, readonly [number, number]>) => {
        const levels = silence()
        for (const key of LEVEL_KEYS) {
            const { bins, hertzPerBin } = key === 'onset' ? quick : fine
            const [low, high] = bands[key]
            const from = Math.max(1, Math.round(low / hertzPerBin))
            const to = Math.min(bins.length, Math.round(high / hertzPerBin))
            let sum = 0
            for (let i = from; i < to; i++) {
                const bin = bins[i] ?? 0
                sum += key === 'onset' ? Math.max(bin - (previous?.[i] ?? bin), 0) : bin
            }
            const raw = to > from ? sum / (to - from) / 255 : 0
            // The floor drops fast and climbs slowly, so steady room noise ends up ignored.
            floors[key] += (raw - floors[key]) * (raw < floors[key] ? 0.1 : 0.002)
            const above = Math.max(raw - floors[key], 0)
            // Scaled to the loudest recent level so a quiet room still reacts.
            peaks[key] = Math.max(above, peaks[key] * 0.998, LEVELS[key].quietest)
            levels[key] = above / peaks[key]
        }
        previous = quick.bins.slice()
        return levels
    }
}

/** One 60 Hz step of the smoothing of a source, in seconds: rises four times faster than it falls, so a short hit still shows. */
export function ease(current: number, target: number, seconds: number) {
    if (!seconds) return target
    return current + (target - current) * Math.min((target > current ? 4 : 1) / (60 * seconds), 1)
}

/** One 60 Hz step towards the target: fast to rise, slower to fall. */
export function follow(current: number, target: number, reactivity: number) {
    const attack = Math.min(1, 0.17 * 9 ** reactivity)
    const release = 0.04 * 9 ** reactivity
    return current + (target - current) * (target > current ? attack : release)
}
