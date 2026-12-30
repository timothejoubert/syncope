import { expect, it } from 'vitest'
import { stepIndex } from '~/utils/step-index'

it('moves one step and loops at both ends', () => {
    expect(stepIndex(1, 1, 4)).toBe(2)
    expect(stepIndex(1, -1, 4)).toBe(0)
    expect(stepIndex(3, 1, 4)).toBe(0)
    expect(stepIndex(0, -1, 4)).toBe(3)
})

it('starts from an end when nothing is current', () => {
    expect(stepIndex(-1, 1, 4)).toBe(0)
    expect(stepIndex(-1, -1, 4)).toBe(3)
})
