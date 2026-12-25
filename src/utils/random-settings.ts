import { CHOICE_KEYS, SEED_MAX, type Settings } from '~/constants/settings'
import type { Variations } from '~/utils/variations'

/** Draws among the allowed options. The seed always changes, and with it the values of random motions. */
export function randomSettings(settings: Settings, variations: Variations, random: () => number = Math.random): Settings {
    const pick = <T>(list: readonly T[] | null, current: T) => list?.[Math.floor(random() * list.length)] ?? current
    return {
        ...settings,
        ...Object.fromEntries(CHOICE_KEYS.map(key => [key, pick<string>(variations[key], settings[key])])),
        palette: pick(variations.palette, settings.palette),
        seed: random() * SEED_MAX,
    }
}
