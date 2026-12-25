import { keysOf, RANGE_KEYS, RANGES, type RangeKey } from '~/constants/settings'
import type { SignalKey } from '~/constants/signals'
import { clamp } from '~/utils/clamp'

export const MODES = { fixed: 'Fixe', sound: 'Son', random: 'Aléatoire', alternate: 'Va-et-vient' }
export type Mode = keyof typeof MODES

export type Limits = [number, number]

interface SoundMotion {
    mode: 'sound'
    signal: SignalKey
    /** Swept from silence to full level. */
    limits: Limits
    /** Silence then sits at the high limit. */
    isInverted: boolean
}

interface TimedMotion {
    /** `random` glides from one random value to the next, `alternate` goes from one limit to the other and back. */
    mode: 'random' | 'alternate'
    limits: Limits
    /** Length of one trip. */
    seconds: number
}

export type Motion = SoundMotion | TimedMotion

/** What can move. `wave` is the pulse that travels outwards from the centre of the image: only sound drives it. */
export const MOTION_RANGES = {
    ...RANGES,
    wave: { label: 'Onde du centre', min: 0, max: 1, step: 0.05 },
}
export type MotionKey = keyof typeof MOTION_RANGES
export const MOTION_KEYS = keysOf(MOTION_RANGES)

/** `null` means fixed. A moving setting ignores its own value. */
export type Motions = Record<RangeKey, Motion | null> & { wave: SoundMotion | null }

export const SECONDS = { min: 0.5, max: 60, step: 0.5, initial: 8 }

/** Trips made so far by each timed motion. */
export type Phases = Record<RangeKey, number>
export const atRest = () => Object.fromEntries(RANGE_KEYS.map(key => [key, 0])) as Phases

/** Reaches from `start` over a share of the whole range, downwards when negative. By default, half of it towards the roomier side. */
export function reachFrom(key: MotionKey, start: number, share?: number): Pick<SoundMotion, 'limits' | 'isInverted'> {
    const { min, max, step } = MOTION_RANGES[key]
    const reach = share ?? (start > (min + max) / 2 ? -0.5 : 0.5)
    const steps = Math.round((start + reach * (max - min)) / step)
    // Decimal steps leave noise such as 0.9500000000000001.
    const end = clamp(Number((steps * step).toFixed(2)), min, max)
    return { limits: end < start ? [end, start] : [start, end], isInverted: reach < 0 }
}

/** Starts from the value on screen, or keeps the limits of the previous motion. */
export function createMotion(key: MotionKey, mode: Exclude<Mode, 'fixed'>, start: number, previous?: Motion | null): Motion {
    const { limits, isInverted } = previous ? { limits: previous.limits, isInverted: false } : reachFrom(key, start)
    if (mode === 'sound') return { mode, signal: 'bass', limits, isInverted }
    return { mode, limits, seconds: previous && 'seconds' in previous ? previous.seconds : SECONDS.initial }
}

export const defaultMotions = (): Motions => ({
    ...Object.fromEntries(RANGE_KEYS.map(key => [key, null])) as Record<RangeKey, null>,
    grain: { mode: 'sound', signal: 'treble', ...reachFrom('grain', RANGES.grain.initial, 0.4) },
    wave: { mode: 'sound', signal: 'bass', ...reachFrom('wave', 0, 1) },
})
