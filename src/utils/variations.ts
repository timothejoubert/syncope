import { isSamePalette, PALETTES, type Palette } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, keysOf, type ChoiceKey, type ChoiceName, type FlatSettings, type Settings } from '~/constants/settings'

/** Options that the sources of a choice go through, or `null` without a source. */
export type Variations
    = { [K in ChoiceKey]: Settings[K][] | null }
        & { palette: Palette[] | null }

/** With a single deformation, as presets were before version 6. */
export type FlatVariations
    = { [K in ChoiceName]: FlatSettings[K][] | null }
        & { palette: Palette[] | null }

export const openVariations = () => ({
    ...Object.fromEntries(CHOICE_KEYS.map(key => [key, keysOf(CHOICES[key].options)])),
    palette: Object.values(PALETTES),
}) as FlatVariations

export const withPalette = (palettes: Palette[], palette: Palette) =>
    palettes.some(other => isSamePalette(other, palette)) ? palettes : [...palettes, palette]
