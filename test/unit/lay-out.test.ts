import { describe, expect, it } from 'vitest'
import { makeRoom } from '~/utils/lay-out'

describe('makeRoom', () => {
    const box = (id: string, x: number, y: number, height = 100) => ({ id, x, y, width: 100, height })

    it('pushes the nodes below, one after the other, and leaves the rest', () => {
        const boxes = [box('grown', 0, 0, 150), box('below', 0, 110), box('last', 0, 230), box('aside', 200, 110), box('far', 0, 900), box('under', 0, 50)]
        expect(makeRoom(boxes, 'grown', 100)).toEqual({ below: { x: 0, y: 174 }, last: { x: 0, y: 298 } })
    })
})
