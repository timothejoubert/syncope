import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { createRoute, defaultRoutes, silence, type Route } from '~/constants/signals'
import { modulate } from '~/utils/modulate'

const at = (bass: number) => ({ ...silence(), bass })

describe('modulate', () => {
    it('leaves the default settings alone in silence', () => {
        expect(modulate(DEFAULT_SETTINGS, defaultRoutes(), silence())).toEqual(DEFAULT_SETTINGS)
    })

    it('sweeps the limits from silence to full level, whatever the value of the setting', () => {
        const density: Route = { signal: 'bass', limits: [20, 40], isInverted: false }
        const routes = { ...defaultRoutes(), density }
        expect([0, 0.5, 1].map(level => modulate(DEFAULT_SETTINGS, routes, at(level)).density)).toEqual([20, 30, 40])
        density.isInverted = true
        expect([0, 0.5, 1].map(level => modulate(DEFAULT_SETTINGS, routes, at(level)).density)).toEqual([40, 30, 20])
    })
})

describe('createRoute', () => {
    it.each([10, 26, 50, 60])('keeps the image still in silence when starting from %d', (start) => {
        const routes = { ...defaultRoutes(), density: createRoute('density', 'bass', start) }
        expect(modulate(DEFAULT_SETTINGS, routes, silence()).density).toBe(start)
        expect(modulate(DEFAULT_SETTINGS, routes, at(1)).density).not.toBe(start)
    })
})
