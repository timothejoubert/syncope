import { CYCLES, effectLabel, isWave, SOURCE_TYPES, type Source } from '~/constants/graph'
import { SIGNALS } from '~/constants/signals'
import type { GraphSession } from '~/utils/parse-graph'

/** Names of everything a cable can leave, by id: waves, and sources, numbered when several would read the same. */
export function sourceNames({ sources, effects }: Pick<GraphSession, 'sources' | 'effects'>): Record<string, string> {
    const nameOf = (source: Source) => {
        const name = SOURCE_TYPES[source.type]
        if (source.type === 'sound') return `${name} : ${SIGNALS[source.signal].label.toLowerCase()}`
        if (source.type === 'rhythm') return `${name} : ${CYCLES.find(([beats]) => beats === source.beats)?.[1]}`
        return name
    }
    const waves = effects.filter(isWave).map(id => [id, effectLabel(id)])
    return Object.fromEntries([...waves, ...sources.map((source, i) => {
        const isSame = (other: Source) => nameOf(other) === nameOf(source)
        const rank = sources.slice(0, i + 1).filter(isSame).length
        return [source.id, sources.filter(isSame).length > 1 ? `${nameOf(source)} ${rank}` : nameOf(source)]
    })])
}
