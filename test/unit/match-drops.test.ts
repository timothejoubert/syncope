import { describe, expect, it } from 'vitest'
import { matchDrops } from '~/utils/match-drops'

describe('matchDrops', () => {
    it('counts found, missed and extra drops', () => {
        expect(matchDrops([10, 60, 120], [11, 90, 119])).toEqual({ found: 2, missed: 1, extra: 1 })
    })

    it('uses a detected drop only once', () => {
        expect(matchDrops([10, 11], [10.5])).toEqual({ found: 1, missed: 1, extra: 0 })
    })

    it('handles nothing marked or nothing detected', () => {
        expect(matchDrops([], [5])).toEqual({ found: 0, missed: 0, extra: 1 })
        expect(matchDrops([5], [])).toEqual({ found: 0, missed: 1, extra: 0 })
    })
})
