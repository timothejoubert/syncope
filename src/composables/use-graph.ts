import { createGlobalState } from '@vueuse/core'
import { useCollapsed } from '~/composables/use-collapsed'
import { useSession } from '~/composables/use-session'
import { canLink, EFFECTS, FIRST_FREE_PATH, isDeformation, isLevel, isLinkKey, isRemovable, isWave, isWaveKey, NEW_DEFORMATION, nodeOf, sortEffects, soundSource, targetsOf, typeOf, WEIGHTS, type Cable, type Condition, type EffectId, type EffectType, type LinkKey, type MotionKey, type Position, type Source, type SourceType, type TargetKey } from '~/constants/graph'
import { reachFrom, SECONDS } from '~/constants/motions'
import { PALETTES } from '~/constants/palettes'
import { choiceOf, keysOf, MAX_COUNT, nameOf, type DeformationId, type RangeName } from '~/constants/settings'
import { withPalette } from '~/utils/variations'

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

    /** A deformation or a wave takes the first free number. `null` when there are as many as the shader can take. */
    function nextId(type: EffectType) {
        const { effects } = session.value
        const ids = EFFECTS[type].isMultiple ? Array.from({ length: MAX_COUNT }, (_, i) => `${type}-${i + 1}`) : [type]
        return (ids as EffectId[]).find(id => !effects.includes(id)) ?? null
    }

    function addEffect(id: EffectId, position: Position) {
        remember()
        const { settings, variations, inputs, links, effects, positions } = session.value
        Object.assign(settings, EFFECTS[typeOf(id)].start)
        if (isDeformation(id)) for (const [name, value] of Object.entries(NEW_DEFORMATION)) Object.assign(settings, { [`${id}.${name}`]: value })
        for (const key of targetsOf(id)) {
            if (isWaveKey(key)) continue
            if (isLinkKey(key)) {
                links[key] ??= []
                variations[key] ??= null
            }
            else inputs[key] ??= null
        }
        positions[id] = position
        session.value.effects = sortEffects([...effects, id])
        return id
    }

    const sourcesOf = (key: TargetKey): string[] => {
        const { inputs, links, waves } = session.value
        if (isWaveKey(key)) {
            const wave = waves[nodeOf(key) as DeformationId]
            return wave ? [wave] : []
        }
        return isLinkKey(key) ? links[key] ?? [] : inputs[key]?.parts.map(({ source }) => source) ?? []
    }

    function unlink({ key, source }: Cable) {
        const { inputs, links, variations, waves } = session.value
        if (isWaveKey(key)) {
            Reflect.deleteProperty(waves, nodeOf(key))
            return
        }
        if (isLinkKey(key)) {
            const left = links[key]?.filter(id => id !== source) ?? []
            Object.assign(links, { [key]: left })
            if (!left.length) Object.assign(variations, { [key]: null })
            return
        }
        const input = inputs[key]
        if (!input) return
        const parts = input.parts.filter(part => part.source !== source)
        inputs[key] = parts.length ? { ...input, parts } : null
    }

    /** Keeps the options already allowed, or allows them all. */
    function allow(key: LinkKey) {
        const { settings, variations } = session.value
        const open = key === 'palette' ? withPalette(Object.values(PALETTES), settings.palette) : keysOf(choiceOf(key).options)
        Object.assign(variations, { [key]: variations[key] ?? open })
    }

    function plug({ key, source }: Cable) {
        const { inputs, links, settings, waves } = session.value
        if (isWaveKey(key)) {
            // A deformation takes one wave: the new one replaces it.
            if (isWave(source)) waves[nodeOf(key) as DeformationId] = source
            return
        }
        if (isLinkKey(key)) {
            allow(key)
            Object.assign(links, { [key]: [...links[key] ?? [], source] })
            return
        }
        const input = inputs[key]
        if (input) {
            input.parts.push({ source, weight: WEIGHTS.max, isInverted: false })
            return
        }
        const { limits, isInverted } = isLevel(key) ? reachFrom('wave', 0, 1) : reachFrom(nameOf(key) as RangeName, settings[key] ?? 0)
        inputs[key] = { limits, parts: [{ source, weight: WEIGHTS.max, isInverted }] }
    }

    /** Adds a source to the ones already linked. `from` is the cable being moved. */
    function link(cable: Cable, from?: Cable) {
        if (!canLink(cable) || sourcesOf(cable.key).includes(cable.source)) return
        remember()
        if (from) unlink(from)
        plug(cable)
    }

    /** Removes nodes by id, with their cables, and other cables. */
    function remove(nodes: string[], cables: Cable[] = []) {
        const { settings, sources, effects, positions, inputs, links, variations } = session.value
        const removed = effects.filter(id => nodes.includes(id) && isRemovable(id))
        const unplugged = effects.flatMap(targetsOf).flatMap(key => sourcesOf(key).map(source => ({ key, source }))).filter(({ key, source }) =>
            nodes.includes(source)
            || cables.some(cable => cable.key === key && cable.source === source)
            || removed.includes(nodeOf(key)))
        if (!removed.length && !unplugged.length && !sources.some(({ id }) => nodes.includes(id))) return
        remember()
        unplugged.forEach(unlink)
        for (const id of removed) {
            for (const key of keysOf(EFFECTS[typeOf(id)].start ?? {})) settings[key] = 0
            // Its settings go with it: the others stay, at zero, since the shader always reads them.
            if (EFFECTS[typeOf(id)].isMultiple) for (const key of targetsOf(id)) for (const part of [settings, inputs, links, variations]) Reflect.deleteProperty(part, key)
        }
        const isTested = (condition: Condition) => 'source' in condition ? !nodes.includes(condition.source) : !removed.includes(nodeOf(condition.choice))
        for (const input of Object.values(inputs)) if (input?.conditions) input.conditions = input.conditions.filter(isTested)
        session.value.sources = sources.filter(({ id }) => !nodes.includes(id))
        session.value.effects = effects.filter(id => !removed.includes(id))
        // A node added later may take the same id, and should start open and enabled.
        const isLeft = (id: string) => session.value.effects.some(effect => effect === id)
        session.value.disabled = session.value.disabled.filter(id => !nodes.includes(id) || isLeft(id))
        collapsed.value = collapsed.value.filter(id => !nodes.includes(id) || isLeft(id))
        for (const id of nodes) if (!isLeft(id)) Reflect.deleteProperty(positions, id)
    }

    function toggleDisabled(id: string) {
        remember()
        const { disabled } = session.value
        session.value.disabled = disabled.includes(id) ? disabled.filter(other => other !== id) : [...disabled, id]
    }

    /** Added last, or as a copy right after another one. Returns its id. */
    function addCondition(key: MotionKey, copied?: Condition) {
        const input = session.value.inputs[key]
        const source = input?.parts[0]?.source
        if (!input || !source) return null
        remember()
        const conditions = input.conditions ?? []
        let index = 1
        while (conditions.some(({ id }) => id === `condition-${index}`)) index++
        const id = `condition-${index}`
        const model = copied ?? { source, isBelow: false, threshold: 0.5, limits: input.limits }
        const at = copied ? conditions.indexOf(copied) + 1 : conditions.length
        input.conditions = [...conditions.slice(0, at), { ...model, id, limits: [...model.limits] }, ...conditions.slice(at)]
        return id
    }

    function removeCondition(key: MotionKey, id: string) {
        const input = session.value.inputs[key]
        if (!input) return
        remember()
        input.conditions = input.conditions?.filter(condition => condition.id !== id)
    }

    /** The first true condition applies: going up gives priority. */
    function moveCondition(key: MotionKey, index: number, shift: -1 | 1) {
        const conditions = session.value.inputs[key]?.conditions
        const condition = conditions?.[index]
        if (!conditions || !condition || !conditions[index + shift]) return
        remember()
        conditions.splice(index, 1)
        conditions.splice(index + shift, 0, condition)
    }

    return { addSource, nextId, addEffect, sourcesOf, link, remove, toggleDisabled, addCondition, removeCondition, moveCondition }
})
