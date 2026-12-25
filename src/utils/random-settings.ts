import { PALETTES } from '~/constants/palettes'
import { CHOICES, keysOf, RANGE_KEYS, RANGES, SEED_MAX, type RangeKey, type Settings } from '~/constants/settings'

export function randomSettings(random: () => number = Math.random): Settings {
    const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)] as T
    return {
        shape: pick(keysOf(CHOICES.shape.options)),
        grid: pick(keysOf(CHOICES.grid.options)),
        field: pick(keysOf(CHOICES.field.options)),
        effect: pick(keysOf(CHOICES.effect.options)),
        palette: pick(keysOf(PALETTES)),
        seed: random() * SEED_MAX,
        ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].draw(random)])) as Record<RangeKey, number>,
    }
}
