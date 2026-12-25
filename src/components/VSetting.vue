<script setup lang="ts">
defineProps<{
    label: string
    value?: string | number
}>()

const varies = defineModel<boolean>('varies', { required: true })
</script>

<template>
    <div
        role="group"
        :aria-label="label"
        :class="$style.root"
    >
        <p :class="$style.head">
            <span :class="$style.label">{{ label }}</span>
            <span>{{ value }}</span>
            <label :class="$style.varies">
                <input
                    v-model="varies"
                    type="checkbox"
                >
                Varier
            </label>
        </p>
        <slot />
        <slot
            v-if="varies"
            name="variation"
        />
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
}

.head {
    display: flex;
    align-items: center;
    font-variant-numeric: tabular-nums;
    gap: 0.6rem;
}

.label {
    font-weight: 600;
}

.varies {
    display: flex;
    min-height: $control-height;
    align-items: center;
    margin-left: auto;
    gap: 0.5rem;
}
</style>
