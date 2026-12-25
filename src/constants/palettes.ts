// Background, then the two colours the gradient travels through.
export const PALETTES = {
    blue: { label: 'Bleu et rose', colors: ['#00008f', '#5a4be0', '#ffb3ad'] },
    plum: { label: 'Prune', colors: ['#2a0a35', '#9a5470', '#bccbd6'] },
    red: { label: 'Rouge sur rouge', colors: ['#4a0000', '#a30000', '#ff2a12'] },
    mono: { label: 'Noir et blanc', colors: ['#050505', '#6b6b6b', '#ffffff'] },
    paper: { label: 'Papier', colors: ['#f1ece2', '#e8b52c', '#12262f'] },
} as const

export type PaletteKey = keyof typeof PALETTES
