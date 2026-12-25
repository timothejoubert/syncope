import { PALETTES, isSamePalette, type Palette } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, keysOf, RANGE_KEYS, RANGES, type ChoiceKey, type RangeKey, type Settings } from '~/constants/settings'

export type Limits = [number, number]

/** What random draws may change: the allowed options or limits of each setting, or `null` when it is fixed. */
export type Variations
    = { [K in ChoiceKey]: Settings[K][] | null }
        & Record<RangeKey, Limits | null>
        & { palette: Palette[] | null }

export const VARIATION_KEYS = [...CHOICE_KEYS, 'palette' as const, ...RANGE_KEYS]

export const fixedVariations = () => Object.fromEntries(VARIATION_KEYS.map(key => [key, null])) as Variations

export const openVariations = () => ({
    ...Object.fromEntries(CHOICE_KEYS.map(key => [key, keysOf(CHOICES[key].options)])),
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, RANGES[key].spread ? [...RANGES[key].spread] : null])),
    palette: Object.values(PALETTES),
}) as Variations

/** Widens limits so that they hold the current value. */
export const holding = ([low, high]: Limits, value: number): Limits => [Math.min(low, value), Math.max(high, value)]

export const withPalette = (palettes: Palette[], palette: Palette) =>
    palettes.some(other => isSamePalette(other, palette)) ? palettes : [...palettes, palette]
