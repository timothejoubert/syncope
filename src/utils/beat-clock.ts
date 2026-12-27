import { clamp } from '~/utils/clamp'

/** 8 bars of 4 beats: what the detection counts before it starts over. */
export const PHRASE = 32
const BPM = { min: 40, max: 240, initial: 120 }
/** Milliseconds without a tap before the next one starts a new count. */
const TAP_PAUSE = 2000
const TAPS = 8
/** Beats: further than this from the music, the clock catches up at once instead of sliding. */
const SLACK = 0.5
/** The detection often hears twice or half the tempo. */
const RATIOS = [1, 0.5, 2]
/** How far a tapped tempo may be from the detected one, as a share. */
const TOLERANCE = 0.08
/** Audio frames, about 8 seconds, without the tapped tempo before a new song is assumed. */
const LOST = 480

const wrap = (value: number, length: number) => ((value % length) + length) % length
/** Distance to the closest multiple of `length`. */
const toNearest = (value: number, length: number) => wrap(value + length / 2, length) - length / 2

/** Counts beats on its own, so it goes on when the music is lost. */
export function createBeatClock() {
    let taps: number[] = []
    let lostFrames = 0
    const clock = {
        /** Beats so far, with the progress of the current one. */
        position: 0,
        bpm: BPM.initial,
        /** Someone tapped where the bar starts: the detection, often off by half a beat or more, no longer decides. */
        isPlaced: false,
        /** The music plays at the tapped tempo. */
        isMatched: false,

        advance(seconds: number) {
            clock.position += seconds * clock.bpm / 60
        },

        /** Slides towards the music. `target` is the beat in the phrase, called on every audio frame. */
        follow(target: number, bpm: number) {
            if (!clock.isPlaced) {
                clock.bpm = clamp(bpm, BPM.min, BPM.max)
                const error = toNearest(target - clock.position, PHRASE)
                if (Math.abs(error) < SLACK) slide(error)
                // Never goes back a whole beat, which would trigger twice.
                else clock.position += wrap(error, PHRASE)
                return
            }
            // A single tap says where the bar starts, not how fast it goes.
            if (!clock.isMatched && taps.length < 2) clock.bpm = clamp(bpm, BPM.min, BPM.max)
            const ratio = RATIOS.find(ratio => Math.abs(bpm * ratio / clock.bpm - 1) < TOLERANCE)
            if (!ratio) {
                // Only once it matched: a tempo the detection never found stays as tapped.
                if (clock.isMatched && ++lostFrames > LOST) clock.release()
                return
            }
            lostFrames = 0
            clock.isMatched = true
            clock.bpm = bpm * ratio
            // On the beat or between two: only the taps tell, so the closest of both is right.
            slide(toNearest(target * ratio - clock.position, Math.min(ratio, 1) / 2))
        },

        /** The first tap of a series is the first beat of a phrase. The tempo takes two. */
        tap(now: number) {
            if (now - (taps.at(-1) ?? -Infinity) > TAP_PAUSE) {
                taps = []
                clock.position = Math.ceil(clock.position / PHRASE) * PHRASE
            }
            const beat = wrap(Math.round(clock.position), PHRASE)
            taps.push(now)
            if (taps.length > 1) {
                const recent = taps.slice(-TAPS)
                clock.bpm = clamp(60000 * (recent.length - 1) / (now - (recent[0] ?? now)), BPM.min, BPM.max)
                clock.position += toNearest(taps.length - 1 - beat, PHRASE) + beat - wrap(clock.position, PHRASE)
            }
            clock.isPlaced = true
            clock.isMatched = false
            lostFrames = 0
        },

        /** Lets the detection place the beats again. */
        release() {
            clock.isPlaced = false
            clock.isMatched = false
            taps = []
        },
    }

    // Slower backwards than the clock advances, so it never turns back.
    function slide(error: number) {
        clock.position += clamp(error * 0.1, -0.01, 0.05)
    }

    return clock
}
