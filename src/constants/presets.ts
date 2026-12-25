import { DEFAULT_SETTINGS, type Settings } from '~/constants/settings'

const preset = (label: string, settings: Partial<Settings>) => ({ label, settings: { ...DEFAULT_SETTINGS, ...settings } })

// Renders picked from the prototype, read from screenshots: the seed was not visible, so framing differs.
export const PRESETS = [
    preset('Bandes tramées', { shape: 'band', grid: 'square', field: 'noise', effect: 'shift', density: 6, amount: 0.56, gradient: 0.85, grain: 0, dither: 0.47 }),
    preset('Calme psychédélique', { shape: 'band', grid: 'square', field: 'noise', effect: 'length', palette: 'mono', density: 22, amount: 0.78, gradient: 0.84, grain: 0.64 }),
    preset('Carrés tournants', { shape: 'band', grid: 'square', field: 'waves', effect: 'rotation', density: 24, amount: 0.54, gradient: 0.6, grain: 0.62, dither: 1 }),
    preset('Spirale hypnotique', { shape: 'arc', grid: 'rings', field: 'waves', effect: 'shift', palette: 'mono', density: 10, amount: 0.51, gradient: 0.59, grain: 0.97, dither: 0.26 }),
    preset('Gélules', { shape: 'circle', grid: 'columns', field: 'waves', effect: 'thickness', palette: 'paper', density: 41, amount: 0.51, gradient: 0.58, grain: 0.66 }),
    preset('Colonnes tramées', { shape: 'line', grid: 'staggered', field: 'waves', effect: 'thickness', palette: 'mono', density: 10, amount: 0.74, gradient: 0.64, grain: 0.5, dither: 1 }),
    preset('Onde sonore', { shape: 'line', grid: 'staggered', field: 'radial', effect: 'vanish', density: 47, amount: 0.95, gradient: 0.59, grain: 0.64 }),
]
