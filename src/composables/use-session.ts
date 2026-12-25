import { computed, ref } from 'vue'
import { createGlobalState, useLocalStorage } from '@vueuse/core'
import type { Settings } from '~/constants/settings'
import { parseSession, type Session } from '~/utils/parse-session'
import { randomSettings } from '~/utils/random-settings'

function read(raw: string) {
    try {
        return parseSession(JSON.parse(raw))
    }
    catch {
        return parseSession(null)
    }
}

/** The render being edited, kept between visits: image settings, sound mapping and reactivity. */
export const useSession = createGlobalState(() => {
    const session = useLocalStorage<Session>('pattern-generator:session', parseSession(null), {
        serializer: { read, write: JSON.stringify },
    })
    const previous = ref<Settings[]>([])

    function load(settings: Settings) {
        previous.value.push({ ...session.value.settings })
        session.value.settings = { ...settings }
    }

    function undo() {
        const settings = previous.value.pop()
        if (settings) session.value.settings = settings
    }

    return {
        session,
        load,
        undo,
        canUndo: computed(() => previous.value.length > 0),
        shuffle: () => load(randomSettings()),
    }
})
