import { computed, ref } from 'vue'
import { createGlobalState, useLocalStorage } from '@vueuse/core'
import { parseGraph, type GraphSession } from '~/utils/parse-graph'
import { randomSettings } from '~/utils/random-settings'

const UNDO_LIMIT = 50

function read(raw: string) {
    try {
        return parseGraph(JSON.parse(raw))
    }
    catch {
        return parseGraph(null)
    }
}

const copy = (session: GraphSession) => read(JSON.stringify(session))

/** The preset being edited, kept between visits. */
export const useSession = createGlobalState(() => {
    const session = useLocalStorage<GraphSession>('syncope:graph', parseGraph(null), {
        serializer: { read, write: JSON.stringify },
    })
    const previous = ref<GraphSession[]>([])

    const remember = () => {
        previous.value = [...previous.value, copy(session.value)].slice(-UNDO_LIMIT)
    }

    function load(preset: GraphSession) {
        remember()
        session.value = copy(preset)
    }

    function undo() {
        const last = previous.value.pop()
        if (last) session.value = last
    }

    function shuffle() {
        remember()
        session.value.settings = randomSettings(session.value.settings, session.value.variations)
    }

    return {
        session,
        remember,
        load,
        undo,
        canUndo: computed(() => previous.value.length > 0),
        shuffle,
    }
})
