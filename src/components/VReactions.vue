<script setup lang="ts">
import { useDetection } from '~/composables/use-detection'

const { changesImageOnDrop } = useDetection()
</script>

<template>
    <label :class="$style.option">
        <input
            v-model="changesImageOnDrop"
            type="checkbox"
        >
        Hasard à chaque drop détecté
    </label>
    <p :class="$style.note">
        Les autres moments (phrase, ambiance, silence) et les transitions arrivent à une prochaine étape.
    </p>
</template>

<style lang="scss" module>
.option {
    display: flex;
    min-height: $control-height;
    align-items: center;
    gap: 0.6rem;
}

.note {
    color: $color-muted;
}
</style>
