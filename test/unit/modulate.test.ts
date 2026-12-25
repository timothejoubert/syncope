import { describe, expect, it } from 'vitest'
import { atRest, createMotion, defaultMotions, type Motion } from '~/constants/motions'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { silence } from '~/constants/signals'
import { modulate } from '~/utils/modulate'

function densityOf(density: Motion, { bass = 0, phase = 0, seed = 1 } = {}) {
    return modulate({ ...DEFAULT_SETTINGS, seed }, { ...defaultMotions(), density }, { ...silence(), bass }, { ...atRest(), density: phase }).density
}

describe('modulate', () => {
    it('leaves the default settings alone in silence', () => {
        expect(modulate(DEFAULT_SETTINGS, defaultMotions(), silence(), atRest())).toEqual(DEFAULT_SETTINGS)
    })

    it('sweeps the limits with the sound, in both directions', () => {
        const motion = { mode: 'sound', signal: 'bass', limits: [20, 40], isInverted: false } satisfies Motion
        expect([0, 0.5, 1].map(bass => densityOf(motion, { bass }))).toEqual([20, 30, 40])
        expect([0, 0.5, 1].map(bass => densityOf({ ...motion, isInverted: true }, { bass }))).toEqual([40, 30, 20])
    })

    it('goes back and forth between the limits, one trip at a time', () => {
        const motion: Motion = { mode: 'alternate', limits: [20, 40], seconds: 8 }
        expect([0, 0.5, 1, 1.5, 2, 3].map(phase => Math.round(densityOf(motion, { phase })))).toEqual([20, 30, 40, 30, 20, 40])
    })

    it('wanders inside the limits without jumping, and differently for another seed', () => {
        const motion: Motion = { mode: 'random', limits: [20, 40], seconds: 8 }
        const path = (seed: number) => Array.from({ length: 5000 }, (_, i) => densityOf(motion, { phase: i / 100, seed }))
        const values = path(1)
        expect(Math.min(...values)).toBeGreaterThanOrEqual(20)
        expect(Math.max(...values)).toBeLessThanOrEqual(40)
        expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(15)
        expect(Math.max(...values.slice(1).map((value, i) => Math.abs(value - (values[i] ?? 0))))).toBeLessThan(0.5)
        expect(path(1)).toEqual(values)
        expect(path(2)[0]).not.toBeCloseTo(values[0] ?? 0)
    })
})

describe('createMotion', () => {
    it.each([10, 26, 50, 60])('keeps the image still in silence when starting from %d', (start) => {
        const motion = createMotion('density', 'sound', start)
        expect(densityOf(motion)).toBe(start)
        expect(densityOf(motion, { bass: 1 })).not.toBe(start)
    })

    it('keeps the limits when the mode changes', () => {
        const sound = createMotion('density', 'sound', 10)
        const random = createMotion('density', 'random', 10, sound)
        expect(random).toEqual({ mode: 'random', limits: sound.limits, seconds: 8 })
        expect(createMotion('density', 'alternate', 10, { mode: 'random', limits: [7, 9], seconds: 3 })).toEqual({ mode: 'alternate', limits: [7, 9], seconds: 3 })
    })
})
