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

    it('takes the tempo from taps, the first one being the first beat of a phrase', () => {
        const clock = createBeatClock()
        clock.position = 5.3
        for (const now of [0, 500, 1000, 1500]) {
            clock.tap(now)
            expect(clock.position % PHRASE).toBe(now / 500)
            clock.advance(0.5)
        }
        expect(clock.bpm).toBe(120)
        for (const now of [9000, 9600]) clock.tap(now)
        expect(clock.bpm).toBe(100)
        expect(clock.position % PHRASE).toBe(1)
    })

    /** Taps four beats at about 120 BPM, then hears `seconds` of a steady detection. */
    function placed(target: (beat: number) => number, bpm: number, seconds = 20) {
        const clock = createBeatClock()
        for (const now of [0, 510, 990, 1500]) clock.tap(now)
        for (let i = 1; i <= seconds * 60; i++) {
            clock.advance(1 / 60)
            clock.follow(target(3 + i / 30) % PHRASE, bpm)
        }
        return clock
    }

    it.each([
        ['between the beats', (beat: number) => beat + 0.5, 120],
        ['on another beat of the bar', (beat: number) => beat + 2, 120],
        ['twice the tempo', (beat: number) => beat * 2 + 1, 240],
        ['half the tempo', (beat: number) => beat / 2, 60],
    ])('stays where it was tapped when the detection is %s', (_, target, bpm) => {
        const clock = placed(target, bpm)
        expect(clock.isMatched).toBe(true)
        expect(clock.bpm).toBe(120)
        expect(clock.position % PHRASE).toBeCloseTo(43 % PHRASE, 1)
    })

    it('takes the tempo of the music after a single tap', () => {
        const clock = createBeatClock()
        clock.tap(0)
        clock.follow(2.5, 90)
        expect(clock.bpm).toBe(90)
        expect(clock.position % PHRASE).toBeCloseTo(0)
    })

    it('keeps a tapped tempo the detection never finds, and lets go on a new song', () => {
        expect(placed(beat => beat, 87).isPlaced).toBe(true)
        const clock = placed(beat => beat, 120)
        for (let i = 0; i < 500; i++) clock.follow(0, 97)
        expect(clock.isPlaced).toBe(false)
    })
})
