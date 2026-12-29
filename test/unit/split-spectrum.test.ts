import { describe, expect, it } from 'vitest'
import { DEFAULT_FREQUENCIES, SPLITS } from '~/constants/signals'
import { bandsOf, hertzAt, moveSplit, parseFrequencies, positionOf } from '~/utils/split-spectrum'

describe('bandsOf', () => {
    it('leaves no gap between the groups', () => {
        const { bass, mid, treble, volume } = bandsOf({ splits: [150, 2000], onset: 'volume' })
        expect([bass, mid, treble, volume]).toEqual([[30, 150], [150, 2000], [2000, 12000], [30, 12000]])
    })

    it('listens for onsets in one group', () => {
        expect(bandsOf({ splits: [150, 2000], onset: 'bass' }).onset).toEqual([30, 150])
    })
})

describe('moveSplit', () => {
    it('stops at the ends and before the other split', () => {
        expect(moveSplit([300, 3000], 0, 10)).toEqual([SPLITS.min, 3000])
        expect(moveSplit([300, 3000], 0, 9000)).toEqual([2400, 3000])
        expect(moveSplit([300, 3000], 1, 100)).toEqual([300, 375])
        expect(moveSplit([300, 3000], 1, 50000)).toEqual([300, SPLITS.max])
    })
})

it('goes from hertz to a position and back', () => {
    expect(positionOf(30)).toBe(0)
    expect(hertzAt(positionOf(440))).toBeCloseTo(440)
})

describe('parseFrequencies', () => {
    it('keeps what is usable', () => {
        expect(parseFrequencies('{"splits":[120,2500],"onset":"bass"}')).toEqual({ splits: [120, 2500], onset: 'bass' })
        expect(parseFrequencies('{"splits":[3000,300],"onset":"bass"}')).toEqual({ ...DEFAULT_FREQUENCIES, onset: 'bass' })
    })

    it.each(['', 'null', '{"splits":"a","onset":"toString"}', '{"splits":[null,"x"]}'])('falls back on %s', (json) => {
        expect(parseFrequencies(json)).toEqual(DEFAULT_FREQUENCIES)
    })
})
