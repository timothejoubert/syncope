<script setup lang="ts">
defineProps<{
    label: string
    isSelected: boolean
    isRemovable: boolean
}>()

defineEmits<{ remove: [] }>()
</script>

<template>
    <article
        :aria-label="label"
        :class="[$style.root, isSelected && $style['root--selected']]"
    >
        <!-- `v-node-handle` is where VGraph lets a node be dragged from. -->
        <header :class="['v-node-handle', $style.head]">
            <h2>{{ label }}</h2>
            <button
                v-if="isRemovable"
                type="button"
                :class="$style.remove"
                :aria-label="`Retirer ${label}`"
                title="Retirer"
                @click="$emit('remove')"
            >
                ×
            </button>
        </header>
        <div :class="$style.body">
            <slot />
        </div>
    </article>
</template>

<style lang="scss" module>
.root {
    border: 1px solid $color-line;
    background: $color-ground;
    cursor: default;
}

.root--selected {
    outline: 2px solid $color-text;
}

.head {
    display: flex;
    min-height: 2.25rem;
    align-items: center;
    justify-content: space-between;
    padding-left: 1rem;
    background: $color-surface;
    cursor: grab;

    &:active {
        cursor: grabbing;
    }
}

.remove {
    width: 2.25rem;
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
