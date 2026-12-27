import { describe, expect, it } from 'vitest'
import { createBeatClock, PHRASE } from '~/utils/beat-clock'

describe('createBeatClock', () => {
    it('goes on by itself', () => {
        const clock = createBeatClock()
        clock.advance(2)
        expect(clock.position).toBe(4)
    })

    it('slides onto the music without ever going back a beat', () => {
        const clock = createBeatClock()
        clock.position = 8.05
        let last = clock.position
        // The music is slightly behind, at 60 BPM.
        for (let i = 0; i < 600; i++) {
            clock.advance(1 / 60)
            clock.follow((7.8 + (i + 1) / 60) % PHRASE, 60)
            expect(clock.position).toBeGreaterThan(last)
            last = clock.position
        }
        expect(clock.position % PHRASE).toBeCloseTo(17.8, 1)
    })

    it('catches up forwards when it is far', () => {
        const clock = createBeatClock()
        clock.position = 40
        clock.follow(4, 128)
        expect(clock.position).toBe(68)
        expect(clock.bpm).toBe(128)
    })

    it('takes the tempo from taps, and starts over after a pause', () => {
        const clock = createBeatClock()
        expect([0, 500, 1000, 1500].map(now => clock.tap(now))).toEqual([false, true, true, true])
        expect(clock.bpm).toBe(120)
        expect([9000, 9600].map(now => clock.tap(now))).toEqual([false, true])
        expect(clock.bpm).toBe(100)
    })
})
