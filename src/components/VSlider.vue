<script setup lang="ts">
defineProps<{
    label: string
    min: number
    max: number
    step: number
    disabled?: boolean
}>()

const model = defineModel<number>({ required: true })
</script>

<template>
    <label :class="$style.root">
        {{ label }}
        <input
            v-model.number="model"
            type="range"
            :min="min"
            :max="max"
            :step="step"
            :disabled="disabled"
        >
    </label>
</template>

<style lang="scss" module>
.root {
    display: grid;
    font-size: 0.9rem;
}
</style>
