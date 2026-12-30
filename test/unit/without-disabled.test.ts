import { describe, expect, it } from 'vitest'
import { atRest } from '~/utils/modulate'
import { parseGraph } from '~/utils/parse-graph'
import { withoutDisabled } from '~/utils/without-disabled'

const part = (source: string) => ({ source, weight: 1, isInverted: false })
const graph = (disabled: unknown[]) => parseGraph({
    version: 6,
    settings: { 'density': 20, 'grain': 0.4, 'glitch': 0.5, 'speed': 2, 'deformation-1.effect': 'rotation', 'deformation-1.amount': 0.7 },
    effects: ['pattern', 'wave-1', 'deformation-1', 'motion', 'color', 'matter', 'glitch'],
    sources: [{ id: 'a', type: 'alternate', seconds: 5 }, { id: 'b', type: 'alternate', seconds: 5 }],
    inputs: {
        'density': { limits: [30, 40], parts: [part('a')] },
        'grain': { limits: [0, 1], parts: [part('a'), part('b')], conditions: [
            { source: 'a', isBelow: true, threshold: 0.5, limits: [0.1, 0.2] },
            { choice: 'deformation-1.effect', option: 'size', isNot: true, limits: [0.3, 0.4] },
        ] },
        'wave-1.level': { limits: [0, 1], parts: [part('b')] },
    },
    variations: { shape: ['band', 'circle'] },
    links: { shape: ['a'] },
    waves: { 'deformation-1': 'wave-1' },
    disabled,
})

describe('withoutDisabled', () => {
    it('changes nothing when every node is enabled', () => {
        const session = graph([])
        expect(withoutDisabled(session)).toBe(session)
    })

    it('gives a value back its own setting when its only source is disabled', () => {
        expect(atRest(graph([])).density).toBe(30)
        expect(atRest(graph(['a'])).density).toBe(20)
    })

    it('leaves a disabled source out of mixes, choices and conditions, but keeps it for its meter', () => {
        const { sources, inputs, links } = withoutDisabled(graph(['a']))
        expect(sources).toHaveLength(2)
        expect(inputs.grain?.parts).toEqual([part('b')])
        expect(inputs.grain?.conditions).toHaveLength(1)
        expect(links.shape).toEqual([])
    })

    it('hides shared effects and removes deformations, with the conditions that test them', () => {
        const { settings, effects, inputs, waves } = withoutDisabled(graph(['deformation-1', 'motion', 'glitch']))
        expect(settings).toMatchObject({ speed: 0, glitch: 0 })
        expect(Object.keys(settings).filter(key => key.startsWith('deformation'))).toEqual([])
        expect(effects).toEqual(['pattern', 'wave-1', 'color', 'matter'])
        expect(inputs.grain?.conditions).toHaveLength(1)
        expect(waves).toEqual({})
    })

    it('unplugs a disabled wave', () => {
        const { waves, settings } = withoutDisabled(graph(['wave-1']))
        expect(waves).toEqual({})
        expect(settings['deformation-1.amount']).toBe(0.7)
    })

    it('leaves the session as it was', () => {
        const session = graph(['a', 'deformation-1', 'wave-1', 'matter'])
        const before = structuredClone(session)
        withoutDisabled(session)
        expect(session).toEqual(before)
    })
})

describe('parseGraph', () => {
    it('keeps the disabled nodes that exist, except those the image needs', () => {
        expect(graph(['a', 'a', 'matter', 'pattern', 'color', 'flash', 'gone', 3]).disabled).toEqual(['a', 'matter'])
        expect(parseGraph(null).disabled).toEqual([])
    })
})
