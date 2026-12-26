<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'
import { atRest } from '~/utils/modulate'
import VPresetButton from '~/components/VPresetButton.vue'
import VPresetMenu from '~/components/VPresetMenu.vue'

const { session, load } = useSession()
const { presets, status, canSave } = usePresets()
const menu = useTemplateRef('menu')

function openBelow(label: string, { currentTarget }: Event) {
    const { left, bottom } = (currentTarget as HTMLElement).getBoundingClientRect()
    menu.value?.open(label, left, bottom)
}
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
                :class="$style.item"
                @contextmenu="canSave && ($event.preventDefault(), menu?.open(preset.label, $event.clientX, $event.clientY))"
            >
                <VPresetButton
                    :class="$style.preset"
                    :label="preset.label"
                    :settings="atRest(preset)"
                    :aria-current="preset.label === session.label || undefined"
                    @click="load(preset)"
                />
                <button
                    v-if="canSave"
                    type="button"
                    :class="$style.more"
                    aria-haspopup="dialog"
                    :aria-label="`Actions pour ${preset.label}`"
                    title="Actions (ou clic droit)"
                    @click="openBelow(preset.label, $event)"
                >
                    ⋯
                </button>
            </li>
        </ul>
        <p
            role="status"
            :class="$style.status"
        >
            {{ status }}
        </p>
        <VPresetMenu
            v-if="canSave"
            ref="menu"
        />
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

.item {
    position: relative;
}

.more {
    position: absolute;
    top: 0;
    right: 0;
    width: 1.75rem;
    min-height: 1.75rem;
    padding: 0;
    border: 0;
    line-height: 1;
}

.preset {
    width: 100%;
    height: 100%;
}

.status {
    color: $color-muted;

    &:empty {
        display: none;
    }
}
</style>
