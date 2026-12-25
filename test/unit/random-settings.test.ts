import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { parseSession } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'
import { openVariations, type Variations } from '~/utils/variations'

const fixed: Variations = { shape: null, grid: null, field: null, effect: null, palette: null }

describe('randomSettings', () => {
    it('only draws valid settings', () => {
        for (let i = 0; i < 200; i++) {
            const settings = randomSettings(DEFAULT_SETTINGS, openVariations())
            expect(parseSession({ settings }).settings).toEqual(settings)
        }
    })

    it('changes only the seed when everything is fixed', () => {
        expect(randomSettings(DEFAULT_SETTINGS, fixed, () => 0.5)).toEqual({ ...DEFAULT_SETTINGS, seed: 10 })
    })

    it.each([0, 0.4, 0.999999])('picks among the allowed options (%d)', (value) => {
        const settings = randomSettings(DEFAULT_SETTINGS, { ...fixed, shape: ['arc', 'band'] }, () => value)
        expect(['arc', 'band']).toContain(settings.shape)
        expect(settings.grid).toBe(DEFAULT_SETTINGS.grid)
    })
})
