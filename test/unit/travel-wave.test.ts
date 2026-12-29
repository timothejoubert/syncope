import { describe, expect, it } from 'vitest'
import { createWave } from '~/utils/travel-wave'

/** Level at a distance from the centre, as the shader reads it. */
function levelAt({ history, offset }: ReturnType<typeof createWave>, distance: number) {
    const at = distance < offset ? distance / offset : distance - offset + 1
    const i = Math.floor(at)
    return history[i]! + (history[i + 1]! - history[i]!) * (at - i)
}

describe('createWave', () => {
    it.each([0.05, 0.35, 0.5, 1, 1.3, 3])('carries a level at the given speed (%d)', (speed) => {
        const wave = createWave(64)
        const levelOf = (step: number) => step / 100
        for (let step = 0; step <= 100; step++) wave.advance(levelOf(step), speed)
        for (const distance of [0, 0.5, 1, 2.7, 4]) {
            // Sent `distance / speed` steps ago.
            expect(levelAt(wave, distance)).toBeCloseTo(levelOf(100 - distance / speed), 4)
        }
    })

    it('stands still at speed 0, and keeps the level of the centre', () => {
        const wave = createWave(8)
        for (const level of [0.2, 0.4, 0.6]) wave.advance(level, 1)
        const travelled = [...wave.history.slice(1)]
        wave.advance(0.9, 0)
        expect([...wave.history.slice(1)]).toEqual(travelled)
        expect(wave.history[0]).toBeCloseTo(0.9)
    })
})
