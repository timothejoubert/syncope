<script setup lang="ts">
import { computed } from 'vue'
import { useTempo } from '~/composables/use-tempo'

const { tempo, tap, release } = useTempo()

const state = computed(() => {
    if (tempo.origin === 'none' && tempo.hasFailed) return 'détection indisponible'
    return { none: 'non détecté', detected: 'détecté', tapped: 'tapé' }[tempo.origin]
})
</script>

<template>
    <div :class="$style.root">
        <p>
            {{ tempo.bpm }} BPM
            <span :class="$style.state">{{ state }}</span>
        </p>
        <!-- On press rather than on release, which comes late. A click without a press comes from the keyboard. -->
        <button
            type="button"
            aria-keyshortcuts="T"
            title="Tape au moins deux fois, en rythme"
            @pointerdown.left="tap"
            @click="$event.detail === 0 && tap()"
        >
            Taper le tempo (T)
        </button>
        <button
            v-if="tempo.origin === 'tapped'"
            type="button"
            @click="release"
        >
            Suivre la musique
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
