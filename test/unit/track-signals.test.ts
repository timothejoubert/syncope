import { describe, expect, it } from 'vitest'
import { DEFAULT_FREQUENCIES, DRUM_KEYS, type Frequencies } from '~/constants/signals'
import { bandsOf } from '~/utils/split-spectrum'
import { DrumHits } from '~/vendor/beatsense'
import { createSignalTracker, ease, follow } from '~/utils/track-signals'

const HERTZ = 20
const spectrum = (from = 0, to = 0, level = 200) =>
    new Uint8Array(1024).map((_, i) => i * HERTZ >= from && i * HERTZ < to ? level : 0)

function createTracker(frequencies: Frequencies = DEFAULT_FREQUENCIES) {
    const track = createSignalTracker()
    return (bins: Uint8Array) => track({ bins, hertzPerBin: HERTZ }, { bins, hertzPerBin: HERTZ }, bandsOf(frequencies))
}

describe('createSignalTracker', () => {
    it('hears each band separately', () => {
        const track = createTracker()
        track(spectrum())
        const levels = track(spectrum(0, 300))
        expect(levels.bass).toBeCloseTo(1)
        expect(levels.mid).toBe(0)
        expect(levels.treble).toBe(0)
    })

    it('follows the splits', () => {
        const track = createTracker({ splits: [100, 3000], onset: 'treble' })
        track(spectrum())
        const levels = track(spectrum(100, 300))
        expect(levels.bass).toBe(0)
        // A part of the group only.
        expect(levels.mid).toBeGreaterThan(0.5)
        expect(levels.onset).toBe(0)
    })

    it('ignores faint sound', () => {
        const track = createTracker()
        track(spectrum())
        expect(track(spectrum(0, 300, 3)).bass).toBeLessThan(0.15)
    })

    it('reports an onset when a sound starts, not while it holds', () => {
        const track = createTracker()
        track(spectrum())
        expect(track(spectrum(0, 12000)).onset).toBeCloseTo(1)
        expect(track(spectrum(0, 12000)).onset).toBe(0)
    })

    it('stops reacting to a steady hum', () => {
        const track = createTracker()
        let level = 0
        for (let i = 0; i < 6000; i++) level = track(spectrum(0, 300, 100)).bass
        expect(level).toBeLessThan(0.05)
    })
})

describe('drum signals', () => {
    it('have the names beatsense gives to its hits', () => {
        expect(Object.keys(new DrumHits().getLastHits()).sort()).toEqual([...DRUM_KEYS].sort())
    })
})

describe('ease', () => {
    it('follows at once without smoothing, else falls slower than it rises', () => {
        expect(ease(0, 1, 0)).toBe(1)
        expect(ease(0, 1, 1)).toBeCloseTo(4 / 60)
        expect(ease(1, 0, 1)).toBeCloseTo(59 / 60)
    })
})

describe('follow', () => {
    it('rises faster than it falls, and faster still when nervous', () => {
        expect(follow(0, 1, 0.5)).toBeGreaterThan(1 - follow(1, 0, 0.5))
        expect(follow(0, 1, 1)).toBeGreaterThan(follow(0, 1, 0))
    })
})
