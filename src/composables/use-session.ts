import { computed, ref } from 'vue'
import { createGlobalState, useLocalStorage } from '@vueuse/core'
import { parseSession, type Session } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'

const UNDO_LIMIT = 50

function read(raw: string) {
    try {
        return parseSession(JSON.parse(raw))
    }
    catch {
        return parseSession(null)
    }
}

const copy = (session: Session) => read(JSON.stringify(session))

/** The preset being edited, kept between visits. */
export const useSession = createGlobalState(() => {
    const session = useLocalStorage<Session>('syncope:session', parseSession(null), {
        serializer: { read, write: JSON.stringify },
    })
    const previous = ref<Session[]>([])

    const remember = () => {
        previous.value = [...previous.value, copy(session.value)].slice(-UNDO_LIMIT)
    }

    function load(preset: Session) {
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
        load,
        undo,
        canUndo: computed(() => previous.value.length > 0),
        shuffle,
    }
})
