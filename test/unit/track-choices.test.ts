import { describe, expect, it } from 'vitest'
import { soundSource, type Source } from '~/constants/graph'
import { parseGraph } from '~/utils/parse-graph'
import { createChoiceTracker } from '~/utils/track-choices'

function setUp(source: Source, key: 'shape' | 'palette' = 'shape') {
    const graph = parseGraph(null)
    graph.sources = [source]
    graph.links[key] = [source.id]
    graph.settings.shape = 'taper'
    graph.variations.shape = ['taper', 'circle', 'band']
    graph.variations.palette = [['#000000', '#000000', '#000000'], ['#ffffff', '#ffffff', '#ffffff']]
    graph.settings.palette = graph.variations.palette[0]!
    const tracker = createChoiceTracker(() => 0)
    return { graph, tracker }
}

describe('createChoiceTracker', () => {
    it('changes once per hit, then waits for the sound to fall back', () => {
        const { graph, tracker } = setUp(soundSource('a', 'bass'))
        const seen = [0, 0.8, 1, 0.65, 0.75, 0.4, 0.8].map((a) => {
            tracker.advance(graph, { a }, {}, 0.1)
            return tracker.read(graph).shape
        })
        expect(seen).toEqual(['taper', 'circle', 'circle', 'circle', 'circle', 'circle', 'band'])
    })

    it('skips triggers, starting with the first one', () => {
        const { graph, tracker } = setUp({ ...soundSource('a', 'bass'), every: 3 })
        const seen = [1, 0, 1, 0, 1, 0, 1].map((a) => {
            tracker.advance(graph, { a }, {}, 0.1)
            return tracker.read(graph).shape
        })
        expect(seen).toEqual(['circle', 'circle', 'circle', 'circle', 'circle', 'circle', 'band'])
    })

    it('goes through the options and back, one per trip', () => {
        const { graph, tracker } = setUp({ id: 'a', type: 'alternate', seconds: 1 })
        const seen = [0, 0.5, 1, 2, 3, 4, 5].map((a) => {
            tracker.advance(graph, {}, { a }, 0.1)
            return tracker.read(graph).shape
        })
        expect(seen).toEqual(['taper', 'taper', 'circle', 'band', 'circle', 'taper', 'circle'])
    })

    it('starts again from the setting when it changes, and leaves an unticked option', () => {
        const { graph, tracker } = setUp({ id: 'a', type: 'random', seconds: 1, path: 0 })
        graph.settings.shape = 'band'
        expect(tracker.read(graph).shape).toBe('band')
        graph.variations.shape = ['circle']
        expect(tracker.read(graph).shape).toBe('circle')
    })

    it('fades from one palette to the next', () => {
        const { graph, tracker } = setUp({ id: 'a', type: 'alternate', seconds: 1 }, 'palette')
        const seen = [[0, 0.1], [1, 0.1], [1, 0.3], [1, 0.3]].map(([a = 0, seconds = 0]) => {
            tracker.advance(graph, {}, { a }, seconds)
            return tracker.read(graph).palette?.[0]
        })
        expect(seen).toEqual(['#000000', '#000000', '#808080', '#ffffff'])
    })
})
