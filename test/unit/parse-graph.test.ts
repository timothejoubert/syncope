import { describe, expect, it } from 'vitest'
import { soundSource } from '~/constants/graph'
import { parseGraph } from '~/utils/parse-graph'

const sound = { mode: 'sound', signal: 'bass', limits: [0, 1], isInverted: true }

describe('parseGraph', () => {
    it('keeps thresholds, and opens them for graphs saved before they existed', () => {
        const { sources } = parseGraph({ version: 5, sources: [{ id: 'a', type: 'sound', signal: 'mid', thresholds: [0.4, 0.8] }, { id: 'b', type: 'sound', signal: 'mid' }] })
        expect(sources.map(source => source.type === 'sound' && source.thresholds)).toEqual([[0.4, 0.8], [0, 1]])
    })

    it('reads rhythm, smoothing and skipped triggers, and drops what is out of range', () => {
        const { sources } = parseGraph({ version: 5, sources: [
            { id: 'a', type: 'rhythm', beats: 8, curve: 'ramp' },
            { id: 'b', type: 'rhythm', beats: 7, curve: 'toString' },
            { id: 'c', type: 'sound', signal: 'mid', smoothing: 1.5, every: 4 },
            { id: 'd', type: 'sound', signal: 'mid', smoothing: 90, every: 0 },
        ] })
        expect(sources).toEqual([
            { id: 'a', type: 'rhythm', beats: 8, curve: 'ramp' },
            { id: 'b', type: 'rhythm', beats: 1, curve: 'pulse' },
            { ...soundSource('c', 'mid'), smoothing: 1.5, every: 4 },
            { ...soundSource('d', 'mid'), smoothing: 3 },
        ])
    })

    it('turns the motions of an older preset into shared sources', () => {
        const { sources, inputs, effects } = parseGraph({
            version: 4,
            settings: { grain: 0, dither: 0, glitch: 0.2, flash: 0, amount: 0 },
            motions: { density: { mode: 'random', limits: [10, 30], seconds: 5 }, amount: sound, dither: sound, grain: null, wave: null },
        })
        expect(sources).toEqual([
            { id: 'random-density', type: 'random', seconds: 5, path: 0 },
            soundSource('bass', 'bass'),
        ])
        expect(inputs.amount).toEqual({ limits: [0, 1], parts: [{ source: 'bass', weight: 1, isInverted: true }] })
        expect(inputs.dither?.parts[0]?.source).toBe('bass')
        expect(effects).toEqual(['pattern', 'deformation', 'wave', 'motion', 'color', 'matter', 'glitch'])
    })

    it('gathers grain and dithering, and lays the graph out again', () => {
        const { effects, inputs, positions } = parseGraph({
            version: 5,
            settings: { amount: 0, glitch: 0, flash: 0 },
            effects: ['pattern', 'color', 'grain', 'dither'],
            sources: [{ id: 'a', type: 'alternate', seconds: 5 }],
            inputs: { grain: { limits: [0, 1], source: 'a' } },
            positions: { pattern: { x: 1, y: 2 }, grain: { x: 3, y: 4 } },
        })
        expect(effects).toEqual(['pattern', 'wave', 'motion', 'color', 'matter'])
        expect(inputs.grain?.parts[0]?.source).toBe('a')
        expect(positions).toEqual({})
    })

    it('gives the wave and the speed of a saved deformation their own nodes, under it', () => {
        const { effects, positions } = parseGraph({ version: 5, effects: ['pattern', 'color', 'deformation', 'matter'], positions: { deformation: { x: 100, y: 50 } } })
        expect(effects).toEqual(['pattern', 'deformation', 'wave', 'motion', 'color', 'matter'])
        expect(positions).toEqual({ deformation: { x: 100, y: 50 }, wave: { x: 100, y: 320 }, motion: { x: 100, y: 480 } })
    })

    it('reads its own output back', () => {
        const graph = parseGraph({ motions: { density: { mode: 'alternate', limits: [10, 30], seconds: 5 } } })
        const placed = { ...graph, effects: [...graph.effects, 'flash' as const], positions: { pattern: { x: 1, y: 2 } } }
        expect(parseGraph(JSON.parse(JSON.stringify(placed)))).toEqual(placed)
    })

    it('opens graphs saved with a single source per setting', () => {
        const { inputs, links } = parseGraph({ version: 5, sources: [{ id: 'a', type: 'alternate' }], inputs: { density: { source: 'a', limits: [10, 30], isInverted: true } }, links: { shape: 'a', grid: null } })
        expect(inputs.density).toEqual({ limits: [10, 30], parts: [{ source: 'a', weight: 1, isInverted: true }] })
        expect(links.shape).toEqual(['a'])
        expect(links.grid).toEqual([])
    })

    it('drops links to missing sources and invalid positions', () => {
        const graph = parseGraph({ version: 5, sources: [{ id: 'a', type: 'nope' }], inputs: { density: { source: 'a', limits: [10, 30] } }, positions: { pattern: { x: 'far' } } })
        expect(graph.sources).toEqual([])
        expect(graph.inputs.density).toBeNull()
        expect(graph.positions).toEqual({})
        expect(graph.effects).toContain('pattern')
    })
})
