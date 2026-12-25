import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, RANGE_KEYS } from '~/constants/settings'
import { parseSession } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'
import { fixedVariations, openVariations } from '~/utils/variations'

describe('randomSettings', () => {
    it('only draws valid settings', () => {
        for (let i = 0; i < 200; i++) {
            const settings = randomSettings(DEFAULT_SETTINGS, openVariations())
            expect(parseSession({ settings }).settings).toEqual(settings)
        }
    })

    it('changes only the seed when everything is fixed', () => {
        const settings = randomSettings(DEFAULT_SETTINGS, fixedVariations(), () => 0.5)
        expect(settings).toEqual({ ...DEFAULT_SETTINGS, seed: 10 })
    })

    it.each([0, 0.4, 0.999999])('stays within narrow limits (%d)', (value) => {
        const variations = { ...fixedVariations(), shape: ['arc' as const], density: [12, 14] as [number, number], grain: [0.3, 0.6] as [number, number] }
        const settings = randomSettings(DEFAULT_SETTINGS, variations, () => value)
        expect(settings.shape).toBe('arc')
        for (const key of RANGE_KEYS) {
            const [low, high] = variations[key] ?? [DEFAULT_SETTINGS[key], DEFAULT_SETTINGS[key]]
            expect(settings[key]).toBeGreaterThanOrEqual(low)
            expect(settings[key]).toBeLessThanOrEqual(high)
        }
    })
})
