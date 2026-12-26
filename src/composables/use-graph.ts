import { createGlobalState } from '@vueuse/core'
import { useCollapsed } from '~/composables/use-collapsed'
import { useSession } from '~/composables/use-session'
import { EFFECTS, FIRST_FREE_PATH, openThresholds, type EffectKey, type Position, type Source, type SourceType } from '~/constants/graph'
import { reachFrom, SECONDS, type MotionKey } from '~/constants/motions'

/** Changes to the graph. Each one can be undone. */
export const useGraph = createGlobalState(() => {
    const { session, remember } = useSession()
    const collapsed = useCollapsed()

    function createSource(type: SourceType): Source {
        const { sources } = session.value
        let index = 1
        while (sources.some(({ id }) => id === `${type}-new-${index}`)) index++
        const id = `${type}-new-${index}`
        if (type === 'sound') return { id, type, signal: 'bass', thresholds: openThresholds() }
        if (type === 'alternate') return { id, type, seconds: SECONDS.initial }
        const paths = sources.map(source => source.type === 'random' ? source.path + 1 : 0)
        return { id, type, seconds: SECONDS.initial, path: Math.max(FIRST_FREE_PATH, ...paths) }
    }

    function addSource(type: SourceType, position: Position) {
        remember()
        const source = createSource(type)
        session.value.positions[source.id] = position
        session.value.sources.push(source)
        return source.id
    }

    function addEffect(key: EffectKey, position: Position) {
        remember()
        const { settings, effects, positions } = session.value
        for (const input of EFFECTS[key].inputs) if (input !== 'wave') settings[input] = EFFECTS[key].start ?? settings[input]
        positions[key] = position
        effects.push(key)
        return key
    }

    /** Replaces the source already linked, and keeps the limits. `from` is the input that the cable leaves. */
    function link(key: MotionKey, source: string, from?: MotionKey) {
        const { inputs, settings } = session.value
        if (key === from || inputs[key]?.source === source) return
        remember()
        if (from) inputs[from] = null
        const reach = key === 'wave' ? reachFrom(key, 0, 1) : reachFrom(key, settings[key])
        inputs[key] = { ...inputs[key] ?? reach, source }
    }

    /** Removes nodes by id, with their links, and links by the input they reach. */
    function remove(nodes: string[], links: MotionKey[] = []) {
        const { inputs, settings, sources, effects, positions } = session.value
        const removed = effects.filter(key => nodes.includes(key) && EFFECTS[key].start !== undefined)
        const keys = (Object.keys(inputs) as MotionKey[]).filter((key) => {
            const input = inputs[key]
            return input && (links.includes(key) || nodes.includes(input.source))
        })
        if (!removed.length && !keys.length && !sources.some(({ id }) => nodes.includes(id))) return
        remember()
        for (const key of keys) inputs[key] = null
        for (const key of removed.flatMap(effect => EFFECTS[effect].inputs)) {
            inputs[key] = null
            if (key !== 'wave') settings[key] = 0
        }
        session.value.sources = sources.filter(({ id }) => !nodes.includes(id))
        session.value.effects = effects.filter(key => !removed.includes(key))
        // A node added later may take the same id, and should open.
        collapsed.value = collapsed.value.filter(id => !nodes.includes(id) || session.value.effects.includes(id as EffectKey))
        for (const id of nodes) if (!session.value.effects.includes(id as EffectKey)) Reflect.deleteProperty(positions, id)
    }

    return { addSource, addEffect, link, remove }
})
