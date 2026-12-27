import type { LinkKey, Source } from '~/constants/graph'
import type { Palette } from '~/constants/palettes'
import { keysOf, type Settings } from '~/constants/settings'
import type { Outputs, Phases } from '~/utils/modulate'
import type { GraphSession } from '~/utils/parse-graph'

/** A sound source triggers a change here… */
export const TRIGGER = 0.7
/** …and has to fall back to here before the next one, so a hesitating level does not flicker. */
const REARM = 0.5
/** Seconds. */
const FADE = 0.6

type Option = NonNullable<Settings[LinkKey]>
type Graph = Pick<GraphSession, 'settings' | 'variations' | 'sources' | 'links'>

interface State {
    /** Own value of the setting: when it changes, the setting starts again from it. */
    origin: string
    option: Option
    isForward: boolean
    /** Colours left behind, while fading. */
    faded?: Palette
    progress: number
}

const idOf = (option: Option) => String(option)

function mix(from: Palette, to: Palette, progress: number) {
    const channel = (color: string, i: number) => parseInt(color.slice(i, i + 2), 16)
    return to.map((color, i) => '#' + [1, 3, 5].map((at) => {
        const start = channel(from[i] ?? color, at)
        return Math.round(start + (channel(color, at) - start) * progress).toString(16).padStart(2, '0')
    }).join('')) as unknown as Palette
}

/** Choices cannot follow a value: each signal of their source moves them to another allowed option. */
export function createChoiceTracker(random: () => number = Math.random) {
    const states: Record<string, State> = {}
    const trips: Record<string, number> = {}
    const armed: Record<string, boolean> = {}
    const counts: Record<string, number> = {}

    function hasFired(source: Source, output: number, phase: number) {
        if (source.type === 'sound') {
            const fires = output >= TRIGGER && armed[source.id] !== false
            if (fires) armed[source.id] = false
            else if (output <= REARM) armed[source.id] = true
            if (!fires) return false
            const count = counts[source.id] ?? 0
            counts[source.id] = count + 1
            // The first one counts, so a new cable shows at once.
            return count % source.every === 0
        }
        const trip = Math.floor(phase)
        const fires = trip > (trips[source.id] ?? trip)
        trips[source.id] = trip
        return fires
    }

    function stateOf(key: LinkKey, { settings, variations }: Graph) {
        const origin = idOf(settings[key])
        const known = states[key]
        const state: State = known?.origin === origin ? known : { origin, option: settings[key] as Option, isForward: true, progress: 1 }
        states[key] = state
        const options: Option[] = variations[key] ?? []
        const index = options.findIndex(option => idOf(option) === idOf(state.option))
        // Its option may have just been unticked.
        if (index < 0 && options[0]) state.option = options[0]
        return { state, options, index: Math.max(index, 0) }
    }

    function shown({ option, faded, progress }: State) {
        return faded && progress < 1 ? mix(faded, option as Palette, progress) : option
    }

    function change(key: LinkKey, source: Source, graph: Graph) {
        const { state, options, index } = stateOf(key, graph)
        if (options.length < 2) return
        let next: number
        if (source.type === 'alternate') {
            if (index === options.length - 1) state.isForward = false
            else if (index === 0) state.isForward = true
            next = index + (state.isForward ? 1 : -1)
        }
        // Any other option, so that each signal shows.
        else next = (index + 1 + Math.floor(random() * (options.length - 1))) % options.length
        if (key === 'palette') {
            state.faded = shown(state) as Palette
            state.progress = 0
        }
        state.option = options[next] ?? state.option
    }

    return {
        advance(graph: Graph, outputs: Outputs, phases: Phases, seconds: number) {
            for (const state of Object.values(states)) state.progress = Math.min(state.progress + seconds / FADE, 1)
            for (const source of graph.sources) {
                if (!hasFired(source, outputs[source.id] ?? 0, phases[source.id] ?? 0)) continue
                for (const key of keysOf(graph.links)) if (graph.links[key]?.includes(source.id)) change(key, source, graph)
            }
        },
        /** Current option of every linked choice. */
        read(graph: Graph): Partial<Settings> {
            const read: Partial<Record<LinkKey, unknown>> = {}
            for (const key of keysOf(graph.links)) if (graph.links[key]?.length) read[key] = shown(stateOf(key, graph).state)
            // Each option comes from the settings or the variations of the same key.
            return read as Partial<Settings>
        },
    }
}
