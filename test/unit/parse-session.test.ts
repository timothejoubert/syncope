import { describe, expect, it } from 'vitest'
import presets from 'virtual:presets'
import { defaultMotions } from '~/constants/motions'
import { PALETTES } from '~/constants/palettes'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { parseSession } from '~/utils/parse-session'
import { parseGraph } from '~/utils/parse-graph'
import { openVariations } from '~/utils/variations'

describe('parseSession', () => {
    it('keeps a valid session through JSON', () => {
        const session = parseSession({
            label: 'Essai',
            settings: { ...DEFAULT_SETTINGS, shape: 'arc', effect: 'tilt', seed: 3 },
            variations: { ...openVariations(), grid: null },
            palettes: [['#000000', '#123456', '#ffffff']],
            motions: {
                ...defaultMotions(),
                density: { mode: 'sound', signal: 'onset', limits: [12, 30], isInverted: true },
                speed: { mode: 'alternate', limits: [0.5, 2], seconds: 12 },
                dither: { mode: 'random', limits: [0, 0.4], seconds: 3 },
                wave: null,
            },
            reactivity: 0.8,
        })
        expect(session.motions.density).toEqual({ mode: 'sound', signal: 'onset', limits: [12, 30], isInverted: true })
        expect(session.motions.speed).toEqual({ mode: 'alternate', limits: [0.5, 2], seconds: 12 })
        expect(session.motions.wave).toBeNull()
        expect(parseSession(JSON.parse(JSON.stringify(session)))).toEqual(session)
    })

    it.each([null, 'text', 12, [], { settings: null, routes: [] }])('falls back to the defaults for %j', (value) => {
        expect(parseSession(value)).toEqual({
            version: 4,
            label: '',
            settings: DEFAULT_SETTINGS,
            variations: openVariations(),
            palettes: [],
            motions: defaultMotions(),
            reactivity: 0.5,
        })
    })

    it('drops unknown or out of range values and keeps the rest', () => {
        const { settings, motions } = parseSession({
            settings: { shape: 'toString', grid: 'rings', palette: 'gold', density: 900, grain: 'a lot', extra: 1 },
            motions: {
                wave: { mode: 'sound', signal: 'bass', limits: [-1, 4] },
                speed: { mode: 'sound', signal: 'drums', limits: [1, 2] },
                grain: { mode: 'random', limits: 'wide', seconds: 0 },
                density: { mode: 'spin' },
            },
        })
        expect(settings).toEqual({ ...DEFAULT_SETTINGS, grid: 'rings', density: 60 })
        expect(motions.wave).toEqual({ mode: 'sound', signal: 'bass', limits: [0, 1], isInverted: false })
        expect(motions.speed).toBeNull()
        expect(motions.grain).toEqual({ mode: 'random', limits: [0.05, 0.55], seconds: 0.5 })
        expect(motions.density).toBeNull()
    })

    it('opens a version 1 session, whose palette was a key', () => {
        expect(parseSession({ version: 1, settings: { palette: 'red' } }).settings.palette).toEqual(PALETTES.red)
    })

    it('turns the strengths of version 2 into limits', () => {
        const { motions } = parseSession({
            version: 2,
            settings: { density: 33, grain: 0.8, glitch: 0.6 },
            routes: {
                wave: { signal: 'mid', strength: 0.5 },
                density: { signal: 'bass', strength: -0.25 },
                grain: { signal: 'treble', strength: 0.4 },
                glitch: { signal: null, strength: 0.5 },
            },
        })
        expect(motions.wave).toEqual({ mode: 'sound', signal: 'mid', limits: [0, 0.5], isInverted: false })
        expect(motions.density).toEqual({ mode: 'sound', signal: 'bass', limits: [20, 33], isInverted: true })
        expect(motions.grain).toEqual({ mode: 'sound', signal: 'treble', limits: [0.8, 1], isInverted: false })
        expect(motions.glitch).toBeNull()
    })

    it('always allows the current value', () => {
        const { variations } = parseSession({
            settings: { shape: 'band', palette: ['#000000', '#111111', '#222222'] },
            variations: { shape: ['line'], palette: [PALETTES.red] },
        })
        expect(variations.shape).toEqual(['line', 'band'])
        expect(variations.palette).toHaveLength(2)
    })

    it('falls back when variations are unusable', () => {
        const { variations } = parseSession({ variations: { shape: ['star'], grid: null } })
        expect(variations).toEqual({ ...openVariations(), grid: null })
    })

    it('reads every saved preset without changing its image', () => {
        expect(presets.length).toBeGreaterThan(0)
        for (const preset of presets as Record<string, unknown>[]) {
            const graph = parseGraph(preset)
            const { field, effect, amount, field2, effect2, amount2, ...shared } = preset.settings as Record<string, unknown>
            const own = preset.version === 6 ? {} : { 'deformation-1.field': field, 'deformation-1.effect': effect, 'deformation-1.amount': amount }
            const second = amount2 ? { 'deformation-2.field': field2, 'deformation-2.effect': effect2, 'deformation-2.amount': amount2 } : {}
            expect(graph).toMatchObject({ label: preset.label, settings: { ...shared, ...own, ...second } })
            expect(parseGraph(JSON.parse(JSON.stringify(graph)))).toEqual(graph)
        }
    })

    it('turns the routes and random limits of version 3 into motions', () => {
        const { motions } = parseSession({
            version: 3,
            variations: { density: [8, 30], grain: [0, 1], speed: null },
            routes: { density: null, grain: { signal: 'treble', limits: [0.2, 0.6], isInverted: true }, speed: null, wave: null },
        })
        expect(motions.density).toEqual({ mode: 'random', limits: [8, 30], seconds: 8 })
        expect(motions.grain).toEqual({ mode: 'sound', signal: 'treble', limits: [0.2, 0.6], isInverted: true })
        expect(motions.speed).toBeNull()
        expect(motions.wave).toBeNull()
    })
})
