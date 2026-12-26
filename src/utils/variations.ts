import { isSamePalette, PALETTES, type Palette } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, keysOf, type ChoiceKey, type Settings } from '~/constants/settings'

/** Options that the sources of a choice go through, or `null` without a source. */
export type Variations
    = { [K in ChoiceKey]: Settings[K][] | null }
        & { palette: Palette[] | null }

export const openVariations = () => ({
    ...Object.fromEntries(CHOICE_KEYS.map(key => [key, keysOf(CHOICES[key].options)])),
    palette: Object.values(PALETTES),
}) as Variations

export const withPalette = (palettes: Palette[], palette: Palette) =>
    palettes.some(other => isSamePalette(other, palette)) ? palettes : [...palettes, palette]
