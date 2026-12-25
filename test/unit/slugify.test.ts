import { expect, it } from 'vitest'
import { slugify } from '~/utils/slugify'

it.each([
    ['Calme psychédélique', 'calme-psychedelique'],
    ['  Été n°2 ! ', 'ete-n-2'],
    ['../../.env', 'env'],
    ['✨', ''],
])('turns %j into %j', (label, slug) => {
    expect(slugify(label)).toBe(slug)
})
