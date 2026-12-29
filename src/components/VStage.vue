<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { useCanvas } from '~/composables/use-canvas'
import { usePlayback } from '~/composables/use-playback'
import { getRenderer } from '~/engine/create-renderer'

const { frame } = usePlayback()
const renderer = getRenderer()

const { redraw } = useCanvas(useTemplateRef('canvas'), (canvas, pixelRatio) => {
    renderer?.paint(canvas, frame.value.settings, frame.value, pixelRatio)
})
watch(frame, redraw)
</script>

<template>
    <p
        v-if="!renderer"
        :class="$style.message"
    >
        Cet outil demande WebGL2, indisponible dans ce navigateur.
    </p>
    <canvas
        v-else
        ref="canvas"
        :class="$style.root"
        role="img"
        aria-label="Motif généré par les paramètres"
    />
</template>

<style lang="scss" module>
.root {
    height: 100%;
}

.message {
    padding: 2rem;
}
</style>
