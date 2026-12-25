<script setup lang="ts">
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'
import { silence } from '~/constants/signals'
import { modulate } from '~/utils/modulate'
import VPresetButton from '~/components/VPresetButton.vue'

const { session, load } = useSession()
const { presets, status, isExisting, save, canSave } = usePresets()
</script>

<template>
    <section
        aria-label="Presets"
        :class="$style.root"
    >
        <ul :class="$style.list">
            <li
                v-for="preset in presets"
                :key="preset.label"
            >
                <VPresetButton
                    :class="$style.preset"
                    :label="preset.label"
                    :settings="modulate(preset.settings, preset.routes, silence())"
                    :aria-current="preset.label === session.label || undefined"
                    @click="load(preset)"
                />
            </li>
        </ul>
        <form
            v-if="canSave"
            :class="$style.form"
            @submit.prevent="save"
        >
            <input
                v-model="session.label"
                type="text"
                aria-label="Nom du preset"
                placeholder="Nom du preset"
                autocomplete="off"
            >
            <button type="submit">
                {{ isExisting ? 'Remplacer' : 'Enregistrer' }}
            </button>
        </form>
        <p
            role="status"
            :class="$style.status"
        >
            {{ status }}
        </p>
    </section>
</template>

<style lang="scss" module>
.root {
    display: grid;
    gap: 0.6rem;
}

.list {
    display: grid;
    padding: 0.4rem;

    // Room for the focus outline, which scrolling would clip.
    margin: -0.4rem;
    gap: 0.6rem;
    grid-auto-columns: 5.75rem;
    grid-auto-flow: column;
    overflow-x: auto;
}

.preset {
    width: 100%;
    height: 100%;
}

.form {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: 1fr auto;
}

.status {
    color: $color-muted;

    &:empty {
        display: none;
    }
}
</style>
