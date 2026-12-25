import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { defaultRoutes, silence } from '~/constants/signals'
import { modulate } from '~/utils/modulate'

const loud = { ...silence(), bass: 1 }

describe('modulate', () => {
    it('leaves the settings alone in silence', () => {
        expect(modulate(DEFAULT_SETTINGS, defaultRoutes(), silence(), 1)).toEqual(DEFAULT_SETTINGS)
    })

    it('moves a range by its signal, scaled to the range, in both directions', () => {
        const settings = { ...DEFAULT_SETTINGS, density: 33 }
        const routes = { ...defaultRoutes(), density: { signal: 'bass' as const, strength: 0.25 } }
        expect(modulate(settings, routes, loud, 1).density).toBe(46.5)
        routes.density.strength = -0.25
        expect(modulate(settings, routes, loud, 1).density).toBe(19.5)
        expect(modulate(settings, routes, loud, 0).density).toBe(33)
    })

    it('stays inside the range', () => {
        const routes = { ...defaultRoutes(), speed: { signal: 'bass' as const, strength: 1 } }
        expect(modulate(DEFAULT_SETTINGS, routes, loud, 1).speed).toBe(3)
        routes.speed.strength = -1
        expect(modulate(DEFAULT_SETTINGS, routes, loud, 1).speed).toBe(0)
    })
})
