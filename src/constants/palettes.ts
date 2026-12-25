/** Background, then the two colours the gradient travels through, as `#rrggbb`. */
export type Palette = readonly [string, string, string]

const palette = (...colors: Palette) => colors

export const PALETTES = {
    blue: palette('#00008f', '#5a4be0', '#ffb3ad'),
    plum: palette('#2a0a35', '#9a5470', '#bccbd6'),
    red: palette('#4a0000', '#a30000', '#ff2a12'),
    mono: palette('#050505', '#6b6b6b', '#ffffff'),
    paper: palette('#f1ece2', '#e8b52c', '#12262f'),
}

export const isSamePalette = (a: Palette, b: Palette) => a.join() === b.join()
