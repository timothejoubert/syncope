<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'
import { atRest } from '~/utils/modulate'
import VPresetButton from '~/components/VPresetButton.vue'
import VPresetMenu from '~/components/VPresetMenu.vue'
import VSavePreset from '~/components/VSavePreset.vue'

const { session, load } = useSession()
const { presets, status, isModified, canSave } = usePresets()
const menu = useTemplateRef('menu')
const list = useTemplateRef('list')

// The row scrolls: a preset just opened, saved or renamed comes into view.
watch(() => session.value.label, () => {
    list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}, { flush: 'post' })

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
        <div :class="$style.current">
            <p>
                <span :class="$style.name">{{ isModified === undefined ? 'Sans preset' : session.label }}</span>
                <span :class="$style.state">{{ isModified ? 'modifié' : isModified === undefined ? 'non enregistré' : 'à jour' }}</span>
            </p>
            <VSavePreset v-if="canSave" />
        </div>
        <ul
            ref="list"
            :class="$style.list"
        >
            <li
                v-for="preset in presets"
                :key="preset.label"
                :class="$style.item"
                @contextmenu="canSave && ($event.preventDefault(), menu?.open(preset.label, $event.clientX, $event.clientY))"
            >
                <VPresetButton
                    :class="$style.preset"
                    :label="preset.label"
                    :title="preset.label"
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
    align-items: center;
    gap: 0.4rem 1.25rem;
    grid-template-columns: auto minmax(0, 1fr);

    @media (width < 48rem) {
        grid-template-columns: minmax(0, 1fr);
    }
}

.current {
    display: flex;
    align-items: center;
    gap: 0.75rem;

    > p {
        width: 9rem;
    }
}

.name,
.state {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.name {
    font-weight: 600;
}

.state {
    color: $color-muted;
    font-size: 0.8125rem;
}

.list {
    display: grid;
    padding: 0.4rem;

    // Room for the focus outline, which scrolling would clip.
    margin: -0.4rem;
    gap: 0.6rem;
    grid-auto-columns: 7rem;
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
    grid-column: 1 / -1;

    &:empty {
        display: none;
    }
}
</style>
