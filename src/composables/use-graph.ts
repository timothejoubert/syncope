import { createGlobalState } from '@vueuse/core'
import { useCollapsed } from '~/composables/use-collapsed'
import { useSession } from '~/composables/use-session'
import { EFFECTS, FIRST_FREE_PATH, isLinkKey, LINK_KEYS, openThresholds, targetsOf, type EffectKey, type LinkKey, type Position, type Source, type SourceType, type TargetKey } from '~/constants/graph'
import { MOTION_KEYS, reachFrom, SECONDS } from '~/constants/motions'
import { openVariations, withPalette } from '~/utils/variations'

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

    function unlink(key: TargetKey) {
        const { inputs, links, variations } = session.value
        if (isLinkKey(key)) {
            links[key] = null
            variations[key] = null
        }
        else inputs[key] = null
    }

    /** Keeps the options already allowed, or allows them all. */
    function allow(key: LinkKey) {
        const { settings } = session.value
        // Each choice has its own option type.
        const variations = session.value.variations as Record<LinkKey, unknown[] | null>
        const open = openVariations()
        variations[key] ??= key === 'palette' ? withPalette(open.palette ?? [], settings.palette) : open[key]
    }

    /** Replaces the source already linked, and keeps the limits or options. `from` is the setting that the cable leaves. */
    function link(key: TargetKey, source: string, from?: TargetKey) {
        const { inputs, links, settings } = session.value
        const current = isLinkKey(key) ? links[key] : inputs[key]?.source
        if (key === from || current === source) return
        remember()
        if (from) unlink(from)
        if (isLinkKey(key)) {
            allow(key)
            links[key] = source
            return
        }
        const reach = key === 'wave' ? reachFrom(key, 0, 1) : reachFrom(key, settings[key])
        inputs[key] = { ...inputs[key] ?? reach, source }
    }

    /** Without a source, the choice only changes with the shuffle button. */
    function vary(key: LinkKey) {
        remember()
        allow(key)
        session.value.links[key] = null
    }

    function fix(key: TargetKey) {
        remember()
        unlink(key)
    }

    /** Removes nodes by id, with their links, and links by the setting they reach. */
    function remove(nodes: string[], targets: TargetKey[] = []) {
        const { inputs, links, settings, sources, effects, positions } = session.value
        const removed = effects.filter(key => nodes.includes(key) && EFFECTS[key].start !== undefined)
        const linked = [...MOTION_KEYS, ...LINK_KEYS].filter((key) => {
            const source = isLinkKey(key) ? links[key] : inputs[key]?.source
            return source && (targets.includes(key) || nodes.includes(source) || removed.some(effect => targetsOf(effect).includes(key)))
        })
        if (!removed.length && !linked.length && !sources.some(({ id }) => nodes.includes(id))) return
        remember()
        linked.forEach(unlink)
        for (const key of removed.flatMap(effect => EFFECTS[effect].inputs)) if (key !== 'wave') settings[key] = 0
        session.value.sources = sources.filter(({ id }) => !nodes.includes(id))
        session.value.effects = effects.filter(key => !removed.includes(key))
        // A node added later may take the same id, and should open.
        collapsed.value = collapsed.value.filter(id => !nodes.includes(id) || session.value.effects.includes(id as EffectKey))
        for (const id of nodes) if (!session.value.effects.includes(id as EffectKey)) Reflect.deleteProperty(positions, id)
    }

    return { addSource, addEffect, link, vary, fix, remove }
})
