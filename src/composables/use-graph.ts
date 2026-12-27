import { createGlobalState } from '@vueuse/core'
import { useCollapsed } from '~/composables/use-collapsed'
import { useSession } from '~/composables/use-session'
import { EFFECT_KEYS, EFFECTS, FIRST_FREE_PATH, isLinkKey, LINK_KEYS, soundSource, targetsOf, WEIGHTS, type Cable, type EffectKey, type LinkKey, type Position, type Source, type SourceType, type TargetKey } from '~/constants/graph'
import { MOTION_KEYS, reachFrom, SECONDS } from '~/constants/motions'
import { DEFAULT_SETTINGS, keysOf } from '~/constants/settings'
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
        if (type === 'sound') return soundSource(id, 'bass')
        if (type === 'rhythm') return { id, type, beats: 1, curve: 'pulse' }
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
        Object.assign(settings, EFFECTS[key].start)
        positions[key] = position
        // In the order of the shader, which the layout follows.
        session.value.effects = EFFECT_KEYS.filter(effect => effect === key || effects.includes(effect))
        return key
    }

    const sourcesOf = (key: TargetKey) => {
        const { inputs, links } = session.value
        return isLinkKey(key) ? links[key] : inputs[key]?.parts.map(({ source }) => source) ?? []
    }

    function unlink({ key, source }: Cable) {
        const { inputs, links, variations } = session.value
        if (isLinkKey(key)) {
            links[key] = links[key].filter(id => id !== source)
            if (!links[key].length) variations[key] = null
            return
        }
        const parts = inputs[key]?.parts.filter(part => part.source !== source) ?? []
        if (inputs[key]) inputs[key] = parts.length ? { ...inputs[key], parts } : null
    }

    /** Keeps the options already allowed, or allows them all. */
    function allow(key: LinkKey) {
        const { settings } = session.value
        // Each choice has its own option type.
        const variations = session.value.variations as Record<LinkKey, unknown[] | null>
        const open = openVariations()
        variations[key] ??= key === 'palette' ? withPalette(open.palette ?? [], settings.palette) : open[key]
    }

    function plug({ key, source }: Cable) {
        const { inputs, links, settings } = session.value
        if (isLinkKey(key)) {
            allow(key)
            links[key] = [...links[key], source]
            return
        }
        const input = inputs[key]
        if (input) {
            input.parts.push({ source, weight: WEIGHTS.max, isInverted: false })
            return
        }
        const { limits, isInverted } = key === 'wave' ? reachFrom(key, 0, 1) : reachFrom(key, settings[key])
        inputs[key] = { limits, parts: [{ source, weight: WEIGHTS.max, isInverted }] }
    }

    /** Adds a source to the ones already linked. `from` is the cable being moved. */
    function link(cable: Cable, from?: Cable) {
        if (sourcesOf(cable.key).includes(cable.source)) return
        remember()
        if (from) unlink(from)
        plug(cable)
    }

    /** Removes nodes by id, with their cables, and other cables. */
    function remove(nodes: string[], cables: Cable[] = []) {
        const { settings, sources, effects, positions } = session.value
        const removed = effects.filter(key => nodes.includes(key) && EFFECTS[key].start !== undefined)
        const unplugged = [...MOTION_KEYS, ...LINK_KEYS].flatMap(key => sourcesOf(key).map(source => ({ key, source }))).filter(({ key, source }) =>
            nodes.includes(source)
            || cables.some(cable => cable.key === key && cable.source === source)
            || removed.some(effect => targetsOf(effect).includes(key)))
        if (!removed.length && !unplugged.length && !sources.some(({ id }) => nodes.includes(id))) return
        remember()
        unplugged.forEach(unlink)
        for (const key of removed.flatMap(effect => keysOf(EFFECTS[effect].start ?? {}))) settings[key] = 0
        // Some actions show even at zero.
        for (const key of removed.flatMap(effect => EFFECTS[effect].choices)) Object.assign(settings, { [key]: DEFAULT_SETTINGS[key] })
        session.value.sources = sources.filter(({ id }) => !nodes.includes(id))
        session.value.effects = effects.filter(key => !removed.includes(key))
        // A node added later may take the same id, and should open.
        collapsed.value = collapsed.value.filter(id => !nodes.includes(id) || session.value.effects.includes(id as EffectKey))
        for (const id of nodes) if (!session.value.effects.includes(id as EffectKey)) Reflect.deleteProperty(positions, id)
    }

    return { addSource, addEffect, sourcesOf, link, remove }
})
