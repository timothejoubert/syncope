import { watch, type Ref } from 'vue'
import { useDevicePixelRatio, useElementSize } from '@vueuse/core'

/** Keeps the canvas at screen resolution, capped at 2, and redraws it when its size changes. */
export function useCanvas(canvas: Readonly<Ref<HTMLCanvasElement | null>>, draw: (canvas: HTMLCanvasElement, pixelRatio: number) => void) {
    const { width, height } = useElementSize(canvas)
    const { pixelRatio } = useDevicePixelRatio()

    function redraw() {
        if (!canvas.value || !width.value || !height.value) return
        const ratio = Math.min(pixelRatio.value, 2)
        const size = { width: Math.round(width.value * ratio), height: Math.round(height.value * ratio) }
        // Setting a canvas size clears it, even to the same value.
        if (canvas.value.width !== size.width || canvas.value.height !== size.height) Object.assign(canvas.value, size)
        draw(canvas.value, ratio)
    }

    watch([width, height, pixelRatio], redraw)
    return { redraw }
}
