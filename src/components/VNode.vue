<script setup lang="ts">
import { computed } from 'vue'
import { useCollapsed } from '~/composables/use-collapsed'

const props = defineProps<{
    id: string
    label: string
    isSelected: boolean
    isRemovable: boolean
}>()

defineEmits<{ remove: [] }>()

const collapsed = useCollapsed()
const isCollapsed = computed({
    get: () => collapsed.value.includes(props.id),
    set: (next) => {
        collapsed.value = next ? [...collapsed.value, props.id] : collapsed.value.filter(id => id !== props.id)
    },
})
</script>

<template>
    <article
        :aria-label="label"
        :class="[$style.root, isSelected && $style['root--selected'], isCollapsed && $style['root--collapsed']]"
    >
        <!-- `v-node-handle` is where VGraph lets a node be dragged from. -->
        <header :class="['v-node-handle', $style.head]">
            <h2 :title="label">
                {{ label }}
            </h2>
            <slot name="actions" />
            <button
                type="button"
                :class="$style.button"
                :aria-expanded="!isCollapsed"
                :aria-label="`Contenu de ${label}`"
                :title="isCollapsed ? 'Déplier' : 'Réduire'"
                @click="isCollapsed = !isCollapsed"
            >
                {{ isCollapsed ? '+' : '−' }}
            </button>
            <button
                v-if="isRemovable"
                type="button"
                :class="$style.button"
                :aria-label="`Retirer ${label}`"
                title="Retirer"
                @click="$emit('remove')"
            >
                ×
            </button>
        </header>
        <div
            v-if="!isCollapsed"
            :class="$style.body"
        >
            <slot />
        </div>
        <slot
            name="connectors"
            :is-collapsed="isCollapsed"
        />
    </article>
</template>

<style lang="scss" module>
.root {
    width: var(--v-node-width, 15.5rem);
    border: 1px solid $color-line;
    background: $color-ground;
    cursor: default;
}

.root--selected {
    outline: 2px solid $color-text;
}

.root--collapsed {
    width: 15.5rem;
}

.head {
    display: flex;
    min-height: 2.25rem;
    align-items: center;
    padding-left: 1rem;

    // On one line: a taller head would cover the node below.
    > h2 {
        overflow: hidden;
        flex: 1;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    background: $color-surface;
    cursor: grab;

    &:active {
        cursor: grabbing;
    }
}

.button {
    width: 1.75rem;
    min-height: 2.25rem;
    padding: 0;
    border: 0;
    background: none;
    font-size: 1.25rem;
    line-height: 1;
}

.body {
    display: grid;
    padding: 0.5rem 1rem 0.75rem;
    gap: 0.5rem;
}
</style>
