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
        <span :class="$style.label">{{ label }}</span>
    </button>
</template>

<style lang="scss" module>
.root {
    display: grid;
    align-content: start;
    padding: 0;
    border: 0;
    font-size: 0.8125rem;
    gap: 0.35rem;
    grid-template-columns: minmax(0, 1fr);
    line-height: 1.2;
    text-align: left;

    &[aria-current] {
        text-decoration: underline;
        text-decoration-thickness: 2px;
        text-underline-offset: 0.2em;
    }
}

.canvas {
    aspect-ratio: 5 / 2;
}

.label {
    overflow: hidden;
    padding-bottom: 0.2em;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
