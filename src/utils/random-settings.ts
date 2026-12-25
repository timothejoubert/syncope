import { CHOICE_KEYS, RANGE_KEYS, RANGES, SEED_MAX, type Settings } from '~/constants/settings'
import type { Variations } from '~/utils/variations'

/** Draws new settings within what may vary. The seed always changes. */
export function randomSettings(settings: Settings, variations: Variations, random: () => number = Math.random): Settings {
    const pick = <T>(list: readonly T[] | null, current: T) => list?.[Math.floor(random() * list.length)] ?? current
    const choices = CHOICE_KEYS.map(key => [key, pick<string>(variations[key], settings[key])])
    const ranges = RANGE_KEYS.map((key) => {
        const limits = variations[key]
        if (!limits) return [key, settings[key]]
        const { step, bias = 1 } = RANGES[key]
        const [low, high] = limits
        const steps = Math.round(random() ** bias * (high - low) / step)
        // Rounded again: adding decimal steps leaves noise such as 0.30000000000000004.
        return [key, Number((low + steps * step).toFixed(4))]
    })
    return {
        ...Object.fromEntries([...choices, ...ranges]),
        palette: pick(variations.palette, settings.palette),
        seed: random() * SEED_MAX,
    } as Settings
}
