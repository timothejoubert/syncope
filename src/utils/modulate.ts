import { RANGE_KEYS, type Settings } from '~/constants/settings'
import type { Route, Routes, SignalLevels } from '~/constants/signals'

/** Where a signal puts what it drives: one limit in silence, the other at full level. */
export function follows({ signal, limits: [low, high], isInverted }: Route, levels: SignalLevels) {
    const level = isInverted ? 1 - levels[signal] : levels[signal]
    return low + (high - low) * level
}

/** Settings as heard: a mapped setting follows its signal and ignores its own value. */
export function modulate(settings: Settings, routes: Routes, levels: SignalLevels): Settings {
    const live = { ...settings }
    for (const key of RANGE_KEYS) {
        const route = routes[key]
        if (route) live[key] = follows(route, levels)
    }
    return live
}
