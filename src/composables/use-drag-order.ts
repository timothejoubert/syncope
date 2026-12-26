import { ref, type Ref } from 'vue'
import { useEventListener, useRafFn } from '@vueuse/core'
import { clamp } from '~/utils/clamp'

/** Pixels before a press becomes a drag: below, it stays a click. */
const THRESHOLD = 5
/** Pixels per second when the pointer is on an edge of the row. */
const SCROLL_SPEED = 900
/** Pixels between the last item and a line drawn after it, doubled. */
const EDGE = 8

/** Drags the children of a row that scrolls sideways. They only move on release. */
export function useDragOrder(list: Readonly<Ref<HTMLElement | null>>, onDrop: (from: number, to: number) => void) {
    /** `shift` follows the pointer, `marker` is where the line goes: `null` when dropping would change nothing. */
    const drag = ref<{ from: number, to: number, shift: number, marker: number | null } | null>(null)
    let press: { id: number, from: number, start: number, x: number, scroll: number } | null = null
    let isClickIgnored = false

    const { pause, resume } = useRafFn(({ delta }) => {
        const row = list.value
        const items = [...row?.children ?? []] as HTMLElement[]
        const item = press && items[press.from]
        if (!row || !press || !item) return stop()

        const { left, right } = row.getBoundingClientRect()
        const zone = Math.min(item.offsetWidth, row.clientWidth / 3)
        const push = Math.min(press.x - left - zone, 0) + Math.max(press.x - right + zone, 0)
        row.scrollLeft += clamp(push / zone, -1, 1) * SCROLL_SPEED * delta / 1000

        const x = clamp(press.x, left, right) - left + row.scrollLeft
        const others = items.filter(other => other !== item)
        const to = others.filter(other => other.offsetLeft + other.offsetWidth / 2 < x).length
        const before = others[to - 1]
        const after = others[to]
        const start = before ? before.offsetLeft + before.offsetWidth : 0
        const end = after ? after.offsetLeft : start + EDGE
        // Kept in the visible part: past the end, the item would make the row longer.
        const place = clamp(
            item.offsetLeft + press.x - press.start + row.scrollLeft - press.scroll,
            row.scrollLeft,
            row.scrollLeft + row.clientWidth - item.offsetWidth,
        )
        drag.value = { from: press.from, to, shift: place - item.offsetLeft, marker: to === press.from ? null : (start + end) / 2 }
    }, { immediate: false })

    function stop() {
        pause()
        press = null
        drag.value = null
    }

    // Touch keeps scrolling the row. Ctrl + click opens the menu on macOS.
    function onPointerdown({ button, ctrlKey, pointerType, pointerId, clientX }: PointerEvent, from: number) {
        if (press || button !== 0 || ctrlKey || pointerType === 'touch') return
        press = { id: pointerId, from, start: clientX, x: clientX, scroll: list.value?.scrollLeft ?? 0 }
    }

    useEventListener(document, 'pointermove', ({ pointerId, clientX, buttons }) => {
        if (pointerId !== press?.id) return
        if (!buttons) return stop()
        press.x = clientX
        if (drag.value || Math.abs(clientX - press.start) < THRESHOLD) return
        list.value?.setPointerCapture(pointerId)
        drag.value = { from: press.from, to: press.from, shift: 0, marker: null }
        resume()
    })

    useEventListener(document, 'pointerup', ({ pointerId }) => {
        if (pointerId !== press?.id) return
        const dropped = drag.value
        stop()
        if (!dropped) return
        // The click that ends a drag must not open the preset.
        isClickIgnored = true
        setTimeout(() => isClickIgnored = false)
        if (dropped.to !== dropped.from) onDrop(dropped.from, dropped.to)
    })

    useEventListener(document, 'pointercancel', ({ pointerId }) => {
        if (pointerId === press?.id) stop()
    })

    useEventListener(document, 'keydown', ({ key }) => {
        if (key === 'Escape' && drag.value) {
            stop()
            isClickIgnored = true
            useEventListener(document, 'pointerup', () => setTimeout(() => isClickIgnored = false), { once: true })
        }
    })

    useEventListener(list, 'click', (event) => {
        if (isClickIgnored) event.stopPropagation()
    }, { capture: true })

    return { drag, onPointerdown }
}
