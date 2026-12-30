<script setup lang="ts">
import { computed } from 'vue'
import { useCollapsed } from '~/composables/use-collapsed'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import { canDisable } from '~/constants/graph'

const props = defineProps<{
    id: string
    label: string
    isSelected: boolean
    isRemovable: boolean
}>()

defineEmits<{ remove: [] }>()

const { session } = useSession()
const { toggleDisabled } = useGraph()
const isDisabled = computed(() => session.value.disabled.includes(props.id))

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
        :class="[$style.root, isSelected && $style['root--selected'], isCollapsed && $style['root--collapsed'], isDisabled && $style['root--disabled']]"
    >
        <!-- `v-node-handle` is where VGraph lets a node be dragged from. -->
        <header :class="['v-node-handle', $style.head]">
            <h2 :title="label">
                {{ label }}
            </h2>
            <slot name="actions" />
            <button
                v-if="canDisable(id)"
                type="button"
                :class="[$style.button, $style.power]"
                :aria-pressed="isDisabled"
                :aria-label="`Désactiver ${label}`"
                :title="isDisabled ? 'Réactiver' : 'Désactiver, en gardant les réglages et les câbles'"
                @click="toggleDisabled(id)"
            >
                <svg
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                >
                    <path d="M8 1.5v6M4.5 3.8a5.5 5.5 0 1 0 7 0" />
                </svg>
            </button>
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

.root--disabled {
    border-style: dashed;

    .head > h2 {
        color: $color-muted;
        text-decoration: line-through;
    }

    // Still readable: its settings can be prepared before it comes back.
    .body {
        opacity: 0.7;
    }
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

.power {
    display: grid;
    place-items: center;

    > svg {
        width: 0.875rem;
        fill: none;
        stroke: currentcolor;
        stroke-linecap: round;
        stroke-width: 1.75;
    }

    &[aria-pressed='true'] {
        background: $color-text;
        color: $color-ground;
    }
}

.body {
    display: grid;
    padding: 0.5rem 1rem 0.75rem;
    gap: 0.5rem;
}
</style>
