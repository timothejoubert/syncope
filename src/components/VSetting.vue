<script setup lang="ts" generic="T extends string">
defineProps<{
    label: string
    value?: string
    modes: Partial<Record<T, string>>
}>()

const mode = defineModel<T>({ required: true })
</script>

<template>
    <div
        role="group"
        :aria-label="label"
        :class="$style.root"
    >
        <span :class="$style.name">
            {{ label }}
            <span
                v-if="value"
                :class="$style.value"
            >{{ value }}</span>
        </span>
        <div>
            <slot />
        </div>
        <select
            v-model="mode"
            :aria-label="`${label}, mode`"
        >
            <option
                v-for="(name, key) in modes"
                :key="key"
                :value="key"
            >
                {{ name }}
            </option>
        </select>
        <div
            v-if="$slots.options"
            :class="$style.options"
        >
            <slot name="options" />
        </div>
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    align-items: start;
    gap: 0.25rem 0.75rem;
    grid-template-columns: var(--v-setting-columns, 6.75rem 1fr 7.5rem);
}

.name {
    display: grid;
    min-height: $control-height;
    align-content: center;
    line-height: 1.2;
}

.value {
    color: $color-muted;
    font-variant-numeric: tabular-nums;
}

.options {
    padding-bottom: 0.75rem;
    grid-column: var(--v-setting-options, 2 / -1);
}
</style>
