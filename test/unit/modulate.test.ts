import { describe, expect, it } from 'vitest'
import { soundSource, type Input, type Source } from '~/constants/graph'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { atRest, follow, readSources } from '~/utils/modulate'
import { parseGraph } from '~/utils/parse-graph'

const read = (source: Source, { bass = 0, phase = 0, seed = 1 } = {}) =>
    readSources([source], { [source.id]: bass }, { [source.id]: phase }, seed)[source.id] ?? NaN

describe('readSources', () => {
    it('ignores sound under the low threshold and peaks at the high one', () => {
        const send = (thresholds: [number, number], levels: number[]) => levels.map(bass => Number(read({ ...soundSource('a', 'bass'), thresholds }, { bass }).toFixed(5)))
        expect(send([0, 1], [0, 0.3, 1])).toEqual([0, 0.3, 1])
        expect(send([0.4, 0.8], [0.2, 0.4, 0.6, 0.8, 1])).toEqual([0, 0, 0.5, 1, 1])
        expect(send([0.5, 0.5], [0.49, 0.5])).toEqual([0, 1])
    })

    it('goes back and forth, one trip at a time', () => {
        const source: Source = { id: 'a', type: 'alternate', seconds: 8 }
        expect([0, 0.5, 1, 1.5, 2].map(phase => Number(read(source, { phase }).toFixed(5)))).toEqual([0, 0.5, 1, 0.5, 0])
    })

    it('follows the beat along each curve', () => {
        const send = (curve: 'pulse' | 'ramp' | 'sine', beats: number) => [0, 0.125, 0.5, 1].map(phase => Number(read({ id: 'a', type: 'rhythm', beats, curve }, { phase }).toFixed(3)))
        expect(send('ramp', 4)).toEqual([0, 0.125, 0.5, 0])
        expect(send('sine', 4)).toEqual([0, 0.146, 1, 0])
        // As short whatever the cycle.
        expect(send('pulse', 1)).toEqual([1, 0.766, 0.25, 1])
        expect(send('pulse', 4)).toEqual([1, 0.25, 0, 1])
    })

    it('wanders without jumping, on its own path, and differently for another seed', () => {
        const pathOf = (path: number, seed = 1) => Array.from({ length: 5000 }, (_, i) => read({ id: 'a', type: 'random', seconds: 8, path }, { phase: i / 100, seed }))
        const values = pathOf(0)
        expect(Math.min(...values)).toBeGreaterThanOrEqual(0)
        expect(Math.max(...values)).toBeLessThanOrEqual(1)
        expect(Math.max(...values.slice(1).map((value, i) => Math.abs(value - (values[i] ?? 0))))).toBeLessThan(0.03)
        expect(pathOf(0)).toEqual(values)
        expect(pathOf(1)).not.toEqual(values)
        expect(pathOf(0, 2)).not.toEqual(values)
    })
})

describe('follow', () => {
    it('sweeps the limits in both directions', () => {
        const part = { source: 'bass', weight: 1, isInverted: false }
        const input: Input = { limits: [20, 40], parts: [part] }
        expect([0, 0.5, 1].map(bass => follow(input, { bass }))).toEqual([20, 30, 40])
        expect([0, 0.5, 1].map(bass => follow({ ...input, parts: [{ ...part, isInverted: true }] }, { bass }))).toEqual([40, 30, 20])
    })
})

describe('follow with several sources', () => {
    it('mixes them by weight, inside the limits', () => {
        const input: Input = { limits: [0, 100], parts: [{ source: 'a', weight: 1, isInverted: false }, { source: 'b', weight: 0.5, isInverted: true }] }
        expect(follow(input, { a: 1, b: 0 })).toBe(100)
        expect(follow(input, { a: 0, b: 1 })).toBe(0)
        expect(follow(input, { a: 0, b: 0 })).toBeCloseTo(33.33)
        expect(follow(input, { a: 1, b: 1 })).toBeCloseTo(66.67)
    })
})

describe('atRest', () => {
    it('leaves the default settings alone in silence', () => {
        expect(atRest(parseGraph(null))).toEqual(DEFAULT_SETTINGS)
    })

    it('leaves out the peak of a pulse', () => {
        const graph = parseGraph(null)
        graph.sources = [{ id: 'a', type: 'rhythm', beats: 1, curve: 'pulse' }]
        graph.inputs.flash = { limits: [0, 1], parts: [{ source: 'a', weight: 1, isInverted: false }] }
        expect(atRest(graph).flash).toBe(0)
    })
})
