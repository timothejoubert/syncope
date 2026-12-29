import { computed, shallowRef } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import { canLink, targetsOf, type Cable } from '~/constants/graph'

/** Either end of a cable. */
export type Connector = Pick<Cable, 'source'> | Pick<Cable, 'key'>

/** Links two connectors picked one after the other: what dragging a cable does, without dragging. */
export const useLinking = createGlobalState(() => {
    const { session } = useSession()
    const { sourcesOf, link, remove } = useGraph()
    const picked = shallowRef<Connector | null>(null)

    // Its node may have been removed since.
    const start = computed(() => {
        const connector = picked.value
        if (!connector) return null
        const { sources, effects } = session.value
        const isThere = 'source' in connector
            ? [...sources.map(({ id }) => id), ...effects].includes(connector.source)
            : effects.some(effect => targetsOf(effect).includes(connector.key))
        return isThere ? connector : null
    })

    const isStart = (connector: Connector) => {
        if (!start.value) return false
        if ('source' in connector) return 'source' in start.value && start.value.source === connector.source
        return 'key' in start.value && start.value.key === connector.key
    }

    function cancel() {
        picked.value = null
    }

    /** Picking both ends of an existing cable removes it. */
    function pick(connector: Connector) {
        if (isStart(connector)) return cancel()
        const cable = { ...start.value, ...connector }
        // Two ends that do not go together: the last one starts a new cable.
        if (!('source' in cable && 'key' in cable) || !canLink(cable)) {
            picked.value = connector
            return
        }
        cancel()
        if (sourcesOf(cable.key).includes(cable.source)) remove([], [cable])
        else link(cable)
    }

    return { start, isStart, pick, cancel }
})
