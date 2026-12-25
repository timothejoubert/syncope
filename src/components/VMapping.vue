<script setup lang="ts">
import { useSession } from '~/composables/use-session'
import { ROUTE_KEYS } from '~/constants/signals'
import VRouteSetting from '~/components/VRouteSetting.vue'
import VSlider from '~/components/VSlider.vue'

const { session } = useSession()
</script>

<template>
    <section :class="$style.root">
        <h2>Mappage</h2>
        <p :class="$style.note">
            Un effet fixe garde sa valeur. Relié à un signal, il parcourt la plage choisie, et le point montre où il en est.
        </p>
        <VSlider
            v-model="session.reactivity"
            label="Réactivité, de douce à nerveuse"
            :min="0"
            :max="1"
            :step="0.05"
        />
        <div>
            <VRouteSetting
                v-for="key in ROUTE_KEYS"
                :key="key"
                :name="key"
            />
        </div>
    </section>
</template>

<style lang="scss" module>
.root {
    display: grid;
    gap: 0.75rem;
}

.note {
    color: $color-muted;
}
</style>
