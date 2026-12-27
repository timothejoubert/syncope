import { describe, expect, it } from 'vitest'
import { sortEffects, soundSource } from '~/constants/graph'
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
        expect(inputs['deformation-1.amount']).toEqual({ limits: [0, 1], parts: [{ source: 'bass', weight: 1, isInverted: true }] })
        expect(inputs.dither?.parts[0]?.source).toBe('bass')
        expect(effects).toEqual(['pattern', 'deformation-1', 'motion', 'color', 'matter', 'glitch'])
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
        expect(effects).toEqual(['pattern', 'motion', 'color', 'matter'])
        expect(inputs.grain?.parts[0]?.source).toBe('a')
        expect(positions).toEqual({})
    })

    it('gives every deformation of version 5 the wave they shared, on their left', () => {
        const level = { limits: [0, 1], parts: [{ source: 'a', weight: 1, isInverted: false }] }
        const { settings, effects, inputs, waves, positions } = parseGraph({
            version: 5,
            settings: { field: 'blocks', effect: 'tilt', amount: 0.4, field2: 'radial', effect2: 'negative', amount2: 0.9 },
            sources: [{ id: 'a', type: 'alternate' }],
            inputs: { wave: level },
            effects: ['pattern', 'color', 'deformation', 'deformation2', 'matter'],
            positions: { deformation: { x: 100, y: 50 }, deformation2: { x: 100, y: 400 } },
        })
        expect(effects).toEqual(['pattern', 'wave-1', 'deformation-1', 'deformation-2', 'motion', 'color', 'matter'])
        expect(settings).toMatchObject({
            'deformation-1.field': 'blocks',
            'deformation-1.effect': 'tilt',
            'deformation-1.amount': 0.4,
            'deformation-2.field': 'radial',
            'deformation-2.effect': 'negative',
            'deformation-2.amount': 0.9,
        })
        expect(inputs['wave-1.level']).toEqual(level)
        expect(waves).toEqual({ 'deformation-1': 'wave-1', 'deformation-2': 'wave-1' })
        expect(positions).toEqual({ 'wave-1': { x: 100, y: 50 }, 'motion': { x: 100, y: 320 }, 'deformation-1': { x: 550, y: 50 }, 'deformation-2': { x: 550, y: 400 } })
    })

    it('keeps several waves and deformations, and drops what is unknown', () => {
        const { settings, effects, waves } = parseGraph({
            version: 6,
            settings: { 'deformation-3.effect': 'size', 'deformation-3.amount': 7, 'deformation-4.field': 'blocks' },
            effects: ['deformation-3', 'deformation-1', 'wave-2', 'wave-9', 'deformation-01', 'pattern-1'],
            waves: { 'deformation-1': 'wave-2', 'deformation-3': 'wave-5' },
        })
        expect(effects).toEqual(['pattern', 'wave-2', 'deformation-1', 'deformation-3', 'motion', 'color', 'matter'])
        expect(waves).toEqual({ 'deformation-1': 'wave-2' })
        expect(settings).toMatchObject({ 'deformation-3.effect': 'size', 'deformation-3.amount': 1 })
        expect(settings).not.toHaveProperty(['deformation-4.field'])
    })

    it('reads its own output back', () => {
        const graph = parseGraph({ motions: { density: { mode: 'alternate', limits: [10, 30], seconds: 5 } } })
        const placed = { ...graph, effects: sortEffects([...graph.effects, 'flash', 'wave-3', 'deformation-2']), positions: { pattern: { x: 1, y: 2 } } }
        const read = parseGraph(JSON.parse(JSON.stringify(placed)))
        expect(read).toMatchObject({ effects: placed.effects, positions: placed.positions })
        expect(parseGraph(JSON.parse(JSON.stringify(read)))).toEqual(read)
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
