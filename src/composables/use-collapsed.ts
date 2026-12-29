import { createGlobalState, useLocalStorage } from '@vueuse/core'

/** Ids of the nodes reduced to their title. A way of viewing, so it stays the same from one preset to the next. */
export const useCollapsed = createGlobalState(() => useLocalStorage<string[]>('syncope:collapsed', []))
