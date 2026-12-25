import { describe, expect, it } from 'vitest'
import { createSignalTracker, follow } from '~/utils/track-signals'

const HERTZ = 20
const spectrum = (from = 0, to = 0, level = 200) =>
    new Uint8Array(1024).map((_, i) => i * HERTZ >= from && i * HERTZ < to ? level : 0)

describe('createSignalTracker', () => {
    it('hears each band separately', () => {
        const track = createSignalTracker(HERTZ)
        track(spectrum())
        const { levels } = track(spectrum(0, 300))
        expect(levels.bass).toBeCloseTo(1)
        expect(levels.mid).toBe(0)
        expect(levels.treble).toBe(0)
    })

    it('ignores faint sound', () => {
        const track = createSignalTracker(HERTZ)
        track(spectrum())
        expect(track(spectrum(0, 300, 3)).levels.bass).toBeLessThan(0.15)
    })

    it('reports an onset when a sound starts, not while it holds', () => {
        const track = createSignalTracker(HERTZ)
        track(spectrum())
        expect(track(spectrum(0, 12000)).levels.onset).toBeCloseTo(1)
        expect(track(spectrum(0, 12000)).levels.onset).toBe(0)
    })

    it('stops reacting to a steady hum', () => {
        const track = createSignalTracker(HERTZ)
        let level = 0
        for (let i = 0; i < 6000; i++) level = track(spectrum(0, 300, 100)).levels.bass
        expect(level).toBeLessThan(0.05)
    })
})

describe('follow', () => {
    it('rises faster than it falls, and faster still when nervous', () => {
        expect(follow(0, 1, 0.5)).toBeGreaterThan(1 - follow(1, 0, 0.5))
        expect(follow(0, 1, 1)).toBeGreaterThan(follow(0, 1, 0))
    })
})
