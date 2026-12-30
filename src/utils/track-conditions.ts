import { FADES, type Condition, type Input, type MotionKey } from '~/constants/graph'
import type { Limits } from '~/constants/motions'
import { keysOf, type Settings } from '~/constants/settings'
import type { Outputs } from '~/utils/modulate'
import type { GraphSession } from '~/utils/parse-graph'

/** Once true, a condition holds until the source is this far on the other side, so a hesitating level does not flicker. */
const SLACK = 0.1

type Inputs = Pick<GraphSession, 'inputs'>

/** Ids of the conditions of an input. */
export interface Verdict {
    /** The first true one, whose limits apply. */
    active: string | null
    held: string[]
}

interface State extends Verdict {
    /** Limits left behind, while fading. */
    from: Limits
    progress: number
}

function isTrue(condition: Condition, wasTrue: boolean, outputs: Outputs, shown: Settings) {
    if ('choice' in condition) return (shown[condition.choice] === condition.option) !== condition.isNot
    const { threshold, isBelow } = condition
    const output = outputs[condition.source] ?? 0
    // Halved near the ends, which the source could otherwise never go past.
    if (isBelow) return output < threshold + (wasTrue ? Math.min(SLACK, (1 - threshold) / 2) : 0)
    return output >= threshold || (wasTrue && output > threshold - Math.min(SLACK, threshold / 2))
}

/** Picks the limits of each input: those of its first true condition, or its own. The source keeps moving the value inside. */
export function createConditionTracker() {
    const states: Partial<Record<MotionKey, State>> = {}

    function limitsOf(key: MotionKey, { limits, conditions }: Input): Limits {
        const state = states[key]
        if (!state) return limits
        const [low, high] = conditions?.find(({ id }) => id === state.active)?.limits ?? limits
        const { from, progress } = state
        return progress < 1 ? [from[0] + (low - from[0]) * progress, from[1] + (high - from[1]) * progress] : [low, high]
    }

    return {
        /** `shown` holds the options displayed. With `Infinity` seconds, nothing fades. */
        advance({ inputs }: Inputs, outputs: Outputs, shown: Settings, seconds: number) {
            for (const key of keysOf(inputs)) {
                const input = inputs[key]
                if (!input?.conditions?.length) {
                    Reflect.deleteProperty(states, key)
                    continue
                }
                const known = states[key]
                const held = input.conditions.filter(condition => isTrue(condition, !!known?.held.includes(condition.id), outputs, shown)).map(({ id }) => id)
                const active = held[0] ?? null
                const state = known?.active === active ? known : { active, from: limitsOf(key, input), progress: 0 }
                const fade = input.fade ?? FADES.initial
                const progress = fade > 0 ? Math.min(state.progress + seconds / fade, 1) : 1
                states[key] = { active, held, from: state.from, progress }
            }
        },
        /** The inputs, with the limits that apply now. */
        apply: (inputs: GraphSession['inputs']) => Object.fromEntries(keysOf(inputs).map((key) => {
            const input = inputs[key]
            return [key, input && { ...input, limits: limitsOf(key, input) }]
        })) as GraphSession['inputs'],
        read: (): Partial<Record<MotionKey, Verdict>> => ({ ...states }),
    }
}
