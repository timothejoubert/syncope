import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, keysOf } from '~/constants/settings'
import { parseGraph } from '~/utils/parse-graph'
import { randomSettings } from '~/utils/random-settings'

// Version 5: older sessions come with sound already linked.
const all = parseGraph({ version: 5, settings: { ...DEFAULT_SETTINGS, dither: 1, glitch: 1, flash: 1, amount2: 1 } })

describe('randomSettings', () => {
    it('only draws valid settings', () => {
        for (let i = 0; i < 200; i++) {
            const settings = randomSettings(all)
            expect(parseGraph({ ...all, settings }).settings).toEqual(settings)
        }
    })

    it('draws every setting', () => {
        const draws = Array.from({ length: 100 }, () => randomSettings(all))
        expect(keysOf(all.settings)).toContain('deformation-2.field')
        for (const key of keysOf(all.settings)) expect(new Set(draws.map(settings => settings[key])).size).toBeGreaterThan(1)
    })

    it('leaves linked values and absent effects alone', () => {
        const graph = parseGraph({
            version: 5,
            settings: { ...DEFAULT_SETTINGS, glitch: 0 },
            sources: [{ id: 'a', type: 'random', seconds: 5, path: 0 }],
            inputs: { density: { limits: [10, 30], parts: [{ source: 'a', weight: 1, isInverted: false }] } },
        })
        const settings = randomSettings(graph, () => 0.999999)
        expect(settings.density).toBe(DEFAULT_SETTINGS.density)
        expect(settings.glitch).toBe(0)
        expect(settings).not.toHaveProperty(['deformation-2.effect'])
        expect(settings.grain).toBe(1)
    })

    it.each([0, 0.4, 0.999999])('draws a linked choice among its options (%d)', (value) => {
        const settings = randomSettings({ ...all, variations: { ...all.variations, shape: ['arc', 'band'] } }, () => value)
        expect(['arc', 'band']).toContain(settings.shape)
    })
})
