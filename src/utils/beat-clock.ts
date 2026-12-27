import { clamp } from '~/utils/clamp'

/** 8 bars of 4 beats: what the detection counts before it starts over. */
export const PHRASE = 32
const BPM = { min: 40, max: 240, initial: 120 }
/** Milliseconds without a tap before the next one starts a new count. */
const TAP_PAUSE = 2000
const TAPS = 8
/** Beats: further than this from the music, the clock catches up at once instead of sliding. */
const SLACK = 0.5

const wrap = (value: number) => ((value % PHRASE) + PHRASE) % PHRASE

/** Counts beats on its own, so it goes on when the music is lost. Never goes back a whole beat, which would trigger twice. */
export function createBeatClock() {
    let taps: number[] = []
    const clock = {
        /** Beats so far, with the progress of the current one. */
        position: 0,
        bpm: BPM.initial,

        advance(seconds: number) {
            clock.position += seconds * clock.bpm / 60
        },

        /** Slides towards the music. `target` is the beat in the phrase, called on every audio frame. */
        follow(target: number, bpm: number) {
            clock.bpm = clamp(bpm, BPM.min, BPM.max)
            const ahead = wrap(target - clock.position)
            const error = ahead > PHRASE / 2 ? ahead - PHRASE : ahead
            // Slower backwards than the clock advances, so it never turns back.
            clock.position += Math.abs(error) < SLACK ? clamp(error * 0.1, -0.01, 0.05) : ahead
        },

        /** Returns whether the tempo is known: it takes two taps. */
        tap(now: number) {
            if (now - (taps.at(-1) ?? -Infinity) > TAP_PAUSE) taps = []
            taps = [...taps, now].slice(-TAPS)
            // A tap is a beat.
            clock.position = Math.round(clock.position)
            const [first = now] = taps
            if (taps.length < 2) return false
            clock.bpm = clamp(60000 * (taps.length - 1) / (now - first), BPM.min, BPM.max)
            return true
        },
    }
    return clock
}
