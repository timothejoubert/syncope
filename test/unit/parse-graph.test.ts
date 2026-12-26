import { describe, expect, it } from 'vitest'
import { parseGraph } from '~/utils/parse-graph'

const sound = { mode: 'sound', signal: 'bass', limits: [0, 1], isInverted: true }

describe('parseGraph', () => {
    it('keeps thresholds, and opens them for graphs saved before they existed', () => {
        const { sources } = parseGraph({ version: 5, sources: [{ id: 'a', type: 'sound', signal: 'mid', thresholds: [0.4, 0.8] }, { id: 'b', type: 'sound', signal: 'mid' }] })
        expect(sources.map(source => source.type === 'sound' && source.thresholds)).toEqual([[0.4, 0.8], [0, 1]])
    })

    it('turns the motions of an older preset into shared sources', () => {
        const { sources, inputs, effects } = parseGraph({
            version: 4,
            settings: { grain: 0, dither: 0, glitch: 0.2, flash: 0, amount: 0 },
            motions: { density: { mode: 'random', limits: [10, 30], seconds: 5 }, amount: sound, dither: sound, grain: null, wave: null },
        })
        expect(sources).toEqual([
            { id: 'random-density', type: 'random', seconds: 5, path: 0 },
            { id: 'bass', type: 'sound', signal: 'bass', thresholds: [0, 1] },
        ])
        expect(inputs.amount).toEqual({ source: 'bass', limits: [0, 1], isInverted: true })
        expect(inputs.dither?.source).toBe('bass')
        expect(effects).toEqual(['pattern', 'color', 'deformation', 'dither', 'glitch'])
    })

    it('reads its own output back', () => {
        const graph = parseGraph({ motions: { density: { mode: 'alternate', limits: [10, 30], seconds: 5 } } })
        const placed = { ...graph, effects: [...graph.effects, 'flash' as const], positions: { pattern: { x: 1, y: 2 } } }
        expect(parseGraph(JSON.parse(JSON.stringify(placed)))).toEqual(placed)
    })

    it('drops links to missing sources and invalid positions', () => {
        const graph = parseGraph({ version: 5, sources: [{ id: 'a', type: 'nope' }], inputs: { density: { source: 'a', limits: [10, 30] } }, positions: { pattern: { x: 'far' } } })
        expect(graph.sources).toEqual([])
        expect(graph.inputs.density).toBeNull()
        expect(graph.positions).toEqual({})
        expect(graph.effects).toContain('pattern')
    })
})
