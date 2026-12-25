import { describe, expect, it } from 'vitest'
import presets from 'virtual:presets'
import { PALETTES } from '~/constants/palettes'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { defaultRoutes } from '~/constants/signals'
import { parseSession } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'
import { fixedVariations, openVariations } from '~/utils/variations'

describe('parseSession', () => {
    it('keeps a valid session through JSON', () => {
        const session = parseSession({
            label: 'Essai',
            settings: randomSettings(DEFAULT_SETTINGS, openVariations()),
            variations: { ...openVariations(), grain: null, density: [10, 60] },
            palettes: [['#000000', '#123456', '#ffffff']],
            routes: { ...defaultRoutes(), density: { signal: 'onset', limits: [12, 30], isInverted: true }, wave: null },
            reactivity: 0.8,
        })
        expect(session.routes.density).toEqual({ signal: 'onset', limits: [12, 30], isInverted: true })
        expect(session.routes.wave).toBeNull()
        expect(parseSession(JSON.parse(JSON.stringify(session)))).toEqual(session)
    })

    it.each([null, 'text', 12, [], { settings: null, routes: [] }])('falls back to the defaults for %j', (value) => {
        expect(parseSession(value)).toEqual({
            version: 3,
            label: '',
            settings: DEFAULT_SETTINGS,
            variations: openVariations(),
            palettes: [],
            routes: defaultRoutes(),
            reactivity: 0.5,
        })
    })

    it('drops unknown or out of range values and keeps the rest', () => {
        const { settings, routes } = parseSession({
            settings: { shape: 'toString', grid: 'rings', palette: 'gold', density: 900, grain: 'a lot', extra: 1 },
            routes: { wave: { signal: 'bass', limits: [-1, 4] }, speed: { signal: 'drums', limits: [1, 2] } },
        })
        expect(settings).toEqual({ ...DEFAULT_SETTINGS, grid: 'rings', density: 60 })
        expect(routes.wave).toEqual({ signal: 'bass', limits: [0, 1], isInverted: false })
        expect(routes.speed).toBeNull()
    })

    it('opens a version 1 session, whose palette was a key', () => {
        expect(parseSession({ version: 1, settings: { palette: 'red' } }).settings.palette).toEqual(PALETTES.red)
    })

    it('turns the strengths of version 2 into limits', () => {
        const { routes } = parseSession({
            version: 2,
            settings: { density: 33, grain: 0.8, glitch: 0.6 },
            routes: {
                wave: { signal: 'mid', strength: 0.5 },
                density: { signal: 'bass', strength: -0.25 },
                grain: { signal: 'treble', strength: 0.4 },
                glitch: { signal: null, strength: 0.5 },
            },
        })
        expect(routes.wave).toEqual({ signal: 'mid', limits: [0, 0.5], isInverted: false })
        expect(routes.density).toEqual({ signal: 'bass', limits: [20, 33], isInverted: true })
        expect(routes.grain).toEqual({ signal: 'treble', limits: [0.8, 1], isInverted: false })
        expect(routes.glitch).toBeNull()
    })

    it('always allows the current value', () => {
        const { variations } = parseSession({
            settings: { shape: 'band', density: 60, palette: ['#000000', '#111111', '#222222'] },
            variations: { shape: ['line'], density: [8, 20], palette: [PALETTES.red] },
        })
        expect(variations.shape).toEqual(['line', 'band'])
        expect(variations.density).toEqual([8, 60])
        expect(variations.palette).toHaveLength(2)
    })

    it('falls back when variations are unusable', () => {
        const { variations } = parseSession({ variations: { shape: ['star'], density: [20, 8], grain: null } })
        expect(variations).toEqual({ ...openVariations(), grain: null })
    })

    it('reads every saved preset without changing it', () => {
        expect(presets.length).toBeGreaterThan(0)
        for (const preset of presets) expect(parseSession(preset)).toEqual(preset)
    })

    it('keeps everything fixed when asked', () => {
        expect(parseSession({ variations: fixedVariations() }).variations).toEqual(fixedVariations())
    })
})
