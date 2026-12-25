<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { useCanvas } from '~/composables/use-canvas'
import type { Settings } from '~/constants/settings'
import { getRenderer, STILL } from '~/engine/create-renderer'

const props = defineProps<{
    label: string
    settings: Settings
}>()

// Half the density: the thumbnail is too small for the full pattern.
const thumbnail = computed(() => ({ ...props.settings, density: Math.max(props.settings.density / 2, 5) }))

useCanvas(useTemplateRef('canvas'), (canvas, pixelRatio) => {
    getRenderer()?.paint(canvas, thumbnail.value, STILL, pixelRatio)
})
</script>

<template>
    <button
        type="button"
        :class="$style.root"
    >
        <canvas
            ref="canvas"
            :class="$style.canvas"
            aria-hidden="true"
        />
        {{ label }}
    </button>
</template>

<style lang="scss" module>
.root {
    display: grid;
    align-content: start;
    padding: 0 0 0.4rem;
    font-size: 0.875rem;
    gap: 0.4rem;
    line-height: 1.25;
}

.canvas {
    aspect-ratio: 1;
}
</style>
