<script setup lang="ts">
import { computed } from 'vue'
import { useTempo } from '~/composables/use-tempo'

const { tempo, tap, release } = useTempo()

const state = computed(() => {
    if (tempo.isDetected) return tempo.isPlaced ? 'détecté, calé' : 'détecté'
    if (tempo.isPlaced) return 'tapé'
    return tempo.hasFailed ? 'détection indisponible' : 'non détecté'
})
</script>

<template>
    <div :class="$style.root">
        <p title="BPM : le nombre de temps par minute">
            {{ tempo.bpm }} BPM
            <span :class="$style.state">{{ state }}</span>
        </p>
        <!-- On press rather than on release, which comes late. A click without a press comes from the keyboard. -->
        <button
            type="button"
            aria-keyshortcuts="T"
            title="Tape les temps d’une mesure, en commençant par le premier"
            @pointerdown.left="tap"
            @click="$event.detail === 0 && tap()"
        >
            Taper à partir du 1 (T)
        </button>
        <button
            v-if="tempo.isPlaced"
            type="button"
            title="Laisse la détection placer les temps"
            @click="release"
        >
            Oublier le calage
        </button>
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    font-variant-numeric: tabular-nums;
    gap: 0.5rem;

    > button {
        padding-inline: 0.5rem;
    }
}

.state {
    color: $color-muted;
}
</style>
