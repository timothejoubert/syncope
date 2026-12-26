import { SOURCE_TYPES, type Source } from '~/constants/graph'
import { SIGNALS } from '~/constants/signals'

/** Names by source id, numbered when several would read the same. */
export function sourceNames(sources: Source[]) {
    const nameOf = (source: Source) => source.type === 'sound' ? `Son : ${SIGNALS[source.signal].label.toLowerCase()}` : SOURCE_TYPES[source.type]
    return Object.fromEntries(sources.map((source, i) => {
        const isSame = (other: Source) => nameOf(other) === nameOf(source)
        const rank = sources.slice(0, i + 1).filter(isSame).length
        return [source.id, sources.filter(isSame).length > 1 ? `${nameOf(source)} ${rank}` : nameOf(source)]
    }))
}
