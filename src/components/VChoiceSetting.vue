<script setup lang="ts">
import { computed } from 'vue'
import { MODES } from '~/constants/motions'
import { useSession } from '~/composables/use-session'
import { CHOICES, keysOf, type ChoiceKey } from '~/constants/settings'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: ChoiceKey }>()

const { session } = useSession()
const options = computed(() => CHOICES[props.name].options as Record<string, string>)

// Each choice has its own option type: plain strings let one component handle them all.
const settings = computed(() => session.value.settings as Record<ChoiceKey, string>)
const variations = computed(() => session.value.variations as Record<ChoiceKey, string[] | null>)

const value = computed({
    get: () => settings.value[props.name],
    set: (next) => {
        settings.value[props.name] = next
        if (allowed.value && !allowed.value.includes(next)) allowed.value = [...allowed.value, next]
    },
})
const allowed = computed({
    get: () => variations.value[props.name],
    set: (next) => {
        variations.value[props.name] = next
        if (next?.[0] && !next.includes(value.value)) settings.value[props.name] = next[0]
    },
})
const mode = computed({
    get: () => allowed.value ? 'random' : 'fixed',
    set: (next) => {
        allowed.value = next === 'random' ? keysOf(options.value) : null
    },
})
</script>

<template>
    <VSetting
        v-model="mode"
        :label="CHOICES[name].label"
        :modes="{ fixed: MODES.fixed, random: MODES.random }"
    >
        <select
            v-model="value"
            :aria-label="CHOICES[name].label"
        >
            <option
                v-for="(label, option) in options"
                :key="option"
                :value="option"
            >
                {{ label }}
            </option>
        </select>
        <template
            v-if="allowed"
            #options
        >
            <div
                :class="$style.options"
                role="group"
                :aria-label="`${CHOICES[name].label} : options du hasard`"
            >
                <label
                    v-for="(label, option) in options"
                    :key="option"
                    :class="$style.option"
                >
                    <input
                        v-model="allowed"
                        type="checkbox"
                        :value="option"
                        :disabled="allowed.length === 1 && allowed[0] === option"
                    >
                    {{ label }}
                </label>
            </div>
        </template>
    </VSetting>
</template>

<style lang="scss" module>
.options {
    display: grid;
    grid-template-columns: repeat(3, auto);
}

.option {
    display: flex;
    min-height: 2.25rem;
    align-items: center;
    gap: 0.5rem;
}
</style>
