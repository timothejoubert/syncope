import { describe, expect, it } from 'vitest'
import { RANGE_KEYS, RANGES } from '~/constants/settings'
import { shaderConstants } from '~/engine/shader-constants'
import { parseSession } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'
import source from '~/engine/pattern.frag?raw'

describe('settings', () => {
    it('only draws valid random settings', () => {
        for (let i = 0; i < 200; i++) {
            const settings = randomSettings()
            expect(parseSession({ settings }).settings).toEqual(settings)
        }
    })

    it.each([0, 0.999999])('stays in range at the edge of the draw (%d)', (value) => {
        const settings = randomSettings(() => value)
        for (const key of RANGE_KEYS) {
            expect(settings[key]).toBeGreaterThanOrEqual(RANGES[key].min)
            expect(settings[key]).toBeLessThanOrEqual(RANGES[key].max)
        }
    })

    it('declares every constant the shader uses', () => {
        const used = source.match(/\b(?:SHAPE|GRID|FIELD|EFFECT)_[A-Z]+\b/g) ?? []
        expect(used.length).toBeGreaterThan(10)
        for (const name of used) expect(shaderConstants()).toContain(`const int ${name} =`)
    })
})
