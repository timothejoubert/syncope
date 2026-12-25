<script setup lang="ts">
import { useSession } from '~/composables/use-session'
import { PALETTES } from '~/constants/palettes'
import { CHOICE_KEYS, CHOICES, RANGE_KEYS, RANGES } from '~/constants/settings'
import VSlider from '~/components/VSlider.vue'

const { session } = useSession()
</script>

<template>
    <div :class="$style.root">
        <label
            v-for="key in CHOICE_KEYS"
            :key="key"
            :class="$style.field"
        >
            {{ CHOICES[key].label }}
            <select v-model="session.settings[key]">
                <option
                    v-for="(label, option) in CHOICES[key].options"
                    :key="option"
                    :value="option"
                >{{ label }}</option>
            </select>
        </label>
        <label :class="$style.field">
            Palette
            <select v-model="session.settings.palette">
                <option
                    v-for="({ label }, option) in PALETTES"
                    :key="option"
                    :value="option"
                >{{ label }}</option>
            </select>
        </label>
        <VSlider
            v-for="key in RANGE_KEYS"
            :key="key"
            v-model="session.settings[key]"
            :label="RANGES[key].label"
            :min="RANGES[key].min"
            :max="RANGES[key].max"
            :step="RANGES[key].step"
        />
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    gap: 0.9rem 1rem;
    grid-template-columns: 1fr 1fr;
}

.field {
    display: grid;
    align-content: start;
    font-size: 0.9rem;
    gap: 0.25rem;
}
</style>
