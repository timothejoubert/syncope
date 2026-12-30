import { describe, expect, it } from 'vitest'
import { soundSource, type Condition } from '~/constants/graph'
import { atRest } from '~/utils/modulate'
import { parseGraph } from '~/utils/parse-graph'
import { createConditionTracker } from '~/utils/track-conditions'

const bass = { id: 'condition-1', source: 'bass', isBelow: false, threshold: 0.6, limits: [8, 20] } satisfies Condition
const spiral = { id: 'condition-2', choice: 'grid', option: 'spiral', isNot: false, limits: [40, 60] } satisfies Condition

function setUp(conditions: Condition[], fade = 0) {
    const graph = parseGraph({
        version: 6,
        settings: { grid: 'columns' },
        sources: [soundSource('volume', 'volume'), soundSource('bass', 'bass')],
        inputs: { density: { limits: [15, 35], parts: [{ source: 'volume' }], conditions, fade } },
    })
    const tracker = createConditionTracker()
    const limits = (level: number, seconds = 1, settings = graph.settings) => {
        tracker.advance(graph, { bass: level }, settings, seconds)
        return tracker.apply(graph.inputs).density?.limits
    }
    return { graph, tracker, limits }
}

describe('createConditionTracker', () => {
    it('gives the limits of the first true condition, or those of the input', () => {
        const { graph, tracker, limits } = setUp([bass, spiral])
        const settings = { ...graph.settings, grid: 'spiral' as const }
        expect(limits(0)).toEqual([15, 35])
        expect(limits(0.6)).toEqual([8, 20])
        expect(limits(0, 1, settings)).toEqual([40, 60])
        expect(limits(1, 1, settings)).toEqual([8, 20])
        expect(tracker.read().density).toMatchObject({ active: 'condition-1', held: ['condition-1', 'condition-2'] })
    })

    it('holds near the threshold, and always lets go at the other end', () => {
        const { limits } = setUp([bass])
        expect([0.59, 0.6, 0.55, 0.5, 0.59].map(level => limits(level)?.[0])).toEqual([15, 8, 8, 15, 15])
        const low = setUp([{ ...bass, threshold: 0.05 }])
        expect([0.05, 0].map(level => low.limits(level)?.[0])).toEqual([8, 15])
        const below = setUp([{ ...bass, isBelow: true, threshold: 0.95 }])
        expect([1, 0.9, 0.96, 1].map(level => below.limits(level)?.[0])).toEqual([15, 8, 8, 15])
    })

    it('fades between limits, from wherever they are, but follows a control at once', () => {
        const { graph, limits } = setUp([bass], 2)
        limits(0, Infinity)
        expect(limits(1, 1)).toEqual([11.5, 27.5])
        expect(limits(0, 1)).toEqual([13.25, 31.25])
        expect(limits(0, 1)).toEqual([15, 35])
        if (graph.inputs.density) graph.inputs.density.limits = [10, 30]
        expect(limits(0, 0)).toEqual([10, 30])
    })

    it('counts in the image at rest', () => {
        const { graph } = setUp([{ ...bass, isBelow: true }])
        expect(atRest(graph).density).toBe(8)
    })
})

describe('parseGraph with conditions', () => {
    it('keeps valid conditions, clamped, and drops the others', () => {
        const { graph } = setUp([bass, { ...spiral, limits: [1, 90] }, { ...bass, source: 'gone' }, { ...spiral, option: 'toString' }], 9)
        expect(graph.inputs.density).toMatchObject({ conditions: [bass, { ...spiral, limits: [6, 60] }], fade: 3 })
        expect(parseGraph(JSON.parse(JSON.stringify(graph)))).toEqual(graph)
    })
})
