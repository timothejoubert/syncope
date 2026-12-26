import { describe, expect, it } from 'vitest'
import { sortByOrder } from '~/utils/sort-by-order'

describe('sortByOrder', () => {
    it('is alphabetical without an order', () => {
        expect(sortByOrder(['c', 'a', 'b'], [])).toEqual(['a', 'b', 'c'])
    })

    it('follows the order, ignores missing files and puts unknown ones last', () => {
        expect(sortByOrder(['a', 'b', 'c', 'd'], ['c', 'gone', 'b'])).toEqual(['c', 'b', 'a', 'd'])
    })
})
