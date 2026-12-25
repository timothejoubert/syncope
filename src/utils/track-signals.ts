import { SIGNAL_KEYS, SIGNALS, silence, type SignalLevels } from '~/constants/signals'

/** Turns successive spectrums (0 to 255 per bin) into one level from 0 to 1 per signal. */
export function createSignalTracker(hertzPerBin: number) {
    const floors = silence()
    const peaks = Object.fromEntries(SIGNAL_KEYS.map(key => [key, SIGNALS[key].quietest])) as SignalLevels
    let previous: Uint8Array | undefined

    return (bins: Uint8Array) => {
        const raw = silence()
        const levels = silence()
        for (const key of SIGNAL_KEYS) {
            const [low, high] = SIGNALS[key].band
            const from = Math.max(1, Math.round(low / hertzPerBin))
            const to = Math.min(bins.length, Math.round(high / hertzPerBin))
            let sum = 0
            for (let i = from; i < to; i++) {
                const bin = bins[i] ?? 0
                sum += key === 'onset' ? Math.max(bin - (previous?.[i] ?? bin), 0) : bin
            }
            raw[key] = to > from ? sum / (to - from) / 255 : 0
            // The floor drops fast and climbs slowly, so steady room noise ends up ignored.
            floors[key] += (raw[key] - floors[key]) * (raw[key] < floors[key] ? 0.1 : 0.002)
            const above = Math.max(raw[key] - floors[key], 0)
            // Scaled to the loudest recent level so a quiet room still reacts.
            peaks[key] = Math.max(above, peaks[key] * 0.998, SIGNALS[key].quietest)
            levels[key] = above / peaks[key]
        }
        previous = bins.slice()
        return { raw, levels }
    }
}

/** One 60 Hz step towards the target: fast to rise, slower to fall. */
export function follow(current: number, target: number, reactivity: number) {
    const attack = Math.min(1, 0.17 * 9 ** reactivity)
    const release = 0.04 * 9 ** reactivity
    return current + (target - current) * (target > current ? attack : release)
}
