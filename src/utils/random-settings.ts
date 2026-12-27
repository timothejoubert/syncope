import { isLevel, isLinkKey, isWaveKey, targetsOf } from '~/constants/graph'
import { PALETTES } from '~/constants/palettes'
import { choiceOf, keysOf, rangeOf, SEED_MAX, type ChoiceKey, type RangeKey, type Settings } from '~/constants/settings'
import type { GraphSession } from '~/utils/parse-graph'

type Graph = Pick<GraphSession, 'settings' | 'variations' | 'palettes' | 'inputs' | 'effects'>

/**
 * Draws every setting on the graph. Cables, limits and allowed options stay: a linked value follows its source,
 * and a linked choice is drawn among its options. The seed gives random sources new values.
 */
export function randomSettings({ settings, variations, palettes, inputs, effects }: Graph, random: () => number = Math.random): Settings {
    const pick = <T>(list: readonly T[], current: T) => list[Math.floor(random() * list.length)] ?? current
    const draw = (key: RangeKey) => {
        const { min, max, step } = rangeOf(key)
        return Number((min + Math.round(random() * (max - min) / step) * step).toFixed(2))
    }
    const keys = effects.flatMap(targetsOf)
    const choices = keys.filter((key): key is ChoiceKey => isLinkKey(key) && key !== 'palette')
    const free = keys.filter((key): key is RangeKey => !isLinkKey(key) && !isWaveKey(key) && !isLevel(key) && !inputs[key])
    return {
        ...settings,
        ...Object.fromEntries(choices.map(key => [key, pick<string>(variations[key] ?? keysOf(choiceOf(key).options), settings[key] ?? '')])),
        ...Object.fromEntries(free.map(key => [key, draw(key)])),
        palette: pick(variations.palette ?? [...Object.values(PALETTES), ...palettes], settings.palette),
        seed: random() * SEED_MAX,
    }
}
