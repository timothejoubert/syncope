import { useEventListener } from '@vueuse/core'

/** Single-letter shortcuts for the whole page, off while typing or picking an option. */
export function useShortcuts(actions: Record<string, () => void>) {
    useEventListener('keydown', ({ key, repeat, ctrlKey, metaKey, altKey, target }) => {
        if (repeat || ctrlKey || metaKey || altKey) return
        if (target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && ['text', 'number'].includes(target.type))) return
        actions[key.toLowerCase()]?.()
    })
}
