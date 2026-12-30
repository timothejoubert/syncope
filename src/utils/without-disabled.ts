import { EFFECTS, targetsOf, typeOf, type Condition, type Waves } from '~/constants/graph'
import { keysOf } from '~/constants/settings'
import type { GraphSession } from '~/utils/parse-graph'

/**
 * The graph as if its disabled nodes had been removed. The sources stay in the list, so that their meters keep moving:
 * they only lose their cables and the conditions that test them.
 */
export function withoutDisabled(session: GraphSession): GraphSession {
    if (!session.disabled.length) return session
    const isOff = (id: string) => session.disabled.includes(id)
    const off = session.effects.filter(isOff)
    const settings = { ...session.settings }
    const inputs = { ...session.inputs }
    const links = { ...session.links }

    for (const id of off) for (const key of targetsOf(id)) {
        for (const part of [inputs, links]) Reflect.deleteProperty(part, key)
        // At zero, a deformation could still show: turning cells changes their proportions, whatever its strength.
        if (EFFECTS[typeOf(id)].isMultiple) Reflect.deleteProperty(settings, key)
        else Object.assign(settings, { [key]: 0 })
    }

    const isTested = (condition: Condition) => 'source' in condition ? !isOff(condition.source) : Object.hasOwn(settings, condition.choice)
    for (const key of keysOf(inputs)) {
        const input = inputs[key]
        if (!input) continue
        const parts = input.parts.filter(({ source }) => !isOff(source))
        inputs[key] = parts.length ? { ...input, parts, conditions: input.conditions?.filter(isTested) } : null
    }
    for (const key of keysOf(links)) links[key] = links[key]?.filter(source => !isOff(source)) ?? []

    return {
        ...session,
        settings,
        inputs,
        links,
        waves: Object.fromEntries(Object.entries(session.waves).filter(([id, wave]) => !isOff(id) && wave && !isOff(wave))) as Waves,
        effects: session.effects.filter(id => !isOff(id)),
    }
}
