import { createGlobalState, useLocalStorage } from '@vueuse/core'
import { DEFAULT_FREQUENCIES } from '~/constants/signals'
import { parseFrequencies } from '~/utils/split-spectrum'

/** Kept in the browser rather than in the presets: it depends on the music and the room. */
export const useFrequencies = createGlobalState(() => useLocalStorage('syncope:frequencies', () => structuredClone(DEFAULT_FREQUENCIES), {
    serializer: { read: parseFrequencies, write: JSON.stringify },
}))
