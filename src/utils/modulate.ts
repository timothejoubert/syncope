import { RANGE_KEYS, RANGES, type Settings } from '~/constants/settings'
import type { Route, Routes, SignalLevels } from '~/constants/signals'
import { clamp } from '~/utils/clamp'

const push = (route: Route, levels: SignalLevels) => route.signal ? route.strength * levels[route.signal] : 0

/** Settings as heard: each mapped range moves by its signal, scaled to the range. */
export function modulate(settings: Settings, routes: Routes, levels: SignalLevels, mix: number): Settings {
    const live = { ...settings }
    for (const key of RANGE_KEYS) {
        const { min, max } = RANGES[key]
        live[key] = clamp(settings[key] + push(routes[key], levels) * mix * (max - min), min, max)
    }
    return live
}
