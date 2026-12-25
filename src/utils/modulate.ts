import type { Motion, Motions, Phases } from '~/constants/motions'
import { RANGE_KEYS, type Settings } from '~/constants/settings'
import type { SignalLevels } from '~/constants/signals'

/** Same input, same draw: undoing or reopening a preset finds the same image. */
function draw(seed: number, index: number) {
    const value = Math.sin(seed * 37.719 + index * 12.9898) * 43758.5453
    return value - Math.floor(value)
}

/** Where a motion stands between its limits, from 0 to 1. */
function share(motion: Motion, levels: SignalLevels, phase: number, seed: number) {
    if (motion.mode === 'sound') return motion.isInverted ? 1 - levels[motion.signal] : levels[motion.signal]
    if (motion.mode === 'alternate') return (1 - Math.cos(phase * Math.PI)) / 2
    const trip = Math.floor(phase)
    const progress = phase - trip
    const from = draw(seed, trip)
    return from + (draw(seed, trip + 1) - from) * progress * progress * (3 - 2 * progress)
}

export function follow(motion: Motion, levels: SignalLevels, phase = 0, seed = 0) {
    const [low, high] = motion.limits
    return low + (high - low) * share(motion, levels, phase, seed)
}

/** Settings as shown: a moving setting follows its motion and ignores its own value. */
export function modulate(settings: Settings, motions: Motions, levels: SignalLevels, phases: Phases): Settings {
    const live = { ...settings }
    RANGE_KEYS.forEach((key, i) => {
        const motion = motions[key]
        // Each setting draws its own path.
        if (motion) live[key] = follow(motion, levels, phases[key], settings.seed + i * 5.3)
    })
    return live
}
