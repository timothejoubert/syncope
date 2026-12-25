import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '~/constants/settings'
import { defaultRoutes } from '~/constants/signals'
import { parseSession } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'

describe('parseSession', () => {
    it('keeps a valid session through JSON', () => {
        const session = parseSession({
            settings: randomSettings(),
            routes: { ...defaultRoutes(), density: { signal: 'onset', strength: -0.5 }, wave: { signal: null, strength: 1 } },
            reactivity: 0.8,
        })
        expect(session.routes.density).toEqual({ signal: 'onset', strength: -0.5 })
        expect(session.routes.wave.signal).toBeNull()
        expect(parseSession(JSON.parse(JSON.stringify(session)))).toEqual(session)
    })

    it.each([null, 'text', 12, [], { settings: null, routes: [] }])('falls back to the defaults for %j', (value) => {
        expect(parseSession(value)).toEqual({ version: 1, settings: DEFAULT_SETTINGS, routes: defaultRoutes(), reactivity: 0.5 })
    })

    it('drops unknown or out of range values and keeps the rest', () => {
        const { settings, routes } = parseSession({
            settings: { shape: 'toString', grid: 'rings', palette: 'gold', density: 900, grain: 'a lot', extra: 1 },
            routes: { wave: { signal: 'bass', strength: -1 }, speed: { signal: 'drums', strength: 0.2 } },
        })
        expect(settings).toEqual({ ...DEFAULT_SETTINGS, grid: 'rings', density: 60 })
        expect(routes.wave.strength).toBe(0)
        expect(routes.speed).toEqual({ signal: null, strength: 0.2 })
    })
})
