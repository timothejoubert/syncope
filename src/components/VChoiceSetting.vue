<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { usePlayback } from '~/composables/use-playback'
import { CHOICE_MODES } from '~/constants/graph'
import { useSession } from '~/composables/use-session'
import { CHOICES, keysOf, type ChoiceKey } from '~/constants/settings'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: ChoiceKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const { link, vary, fix } = useGraph()
const options = computed(() => CHOICES[props.name].options as Record<string, string>)

// Each choice has its own option type: plain strings let one component handle them all.
const settings = computed(() => session.value.settings as Record<ChoiceKey, string>)
const variations = computed(() => session.value.variations as Record<ChoiceKey, string[] | null>)

const value = computed({
    get: () => settings.value[props.name],
    set: (next) => {
        settings.value[props.name] = next
    },
})
const allowed = computed({
    get: () => variations.value[props.name],
    set: (next) => {
        // In list order, which is the order a back and forth follows.
        variations.value[props.name] = next && keysOf(options.value).filter(option => next.includes(option))
        if (next?.[0] && !next.includes(value.value)) settings.value[props.name] = next[0]
    },
})
const mode = computed({
    get: () => session.value.links[props.name] ?? (allowed.value ? 'shuffle' : 'fixed'),
    set: (next) => {
        if (next === 'fixed') fix(props.name)
        else if (next === 'shuffle') vary(props.name)
        else link(props.name, next)
    },
})
</script>

<template>
    <VSetting
        v-model="mode"
        :name="name"
        :label="CHOICES[name].label"
        :modes="CHOICE_MODES"
    >
        <template
            v-if="!allowed"
            #inline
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
        </template>
        <template
            v-if="allowed"
            #default
        >
            <div
                :class="$style.options"
                role="group"
                :aria-label="`${CHOICES[name].label} : options permises`"
            >
                <label
                    v-for="(label, option) in options"
                    :key="option"
                    :class="[$style.option, frame.settings[name] === option && $style['option--shown']]"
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

.option--shown {
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 0.2em;
}

.option {
    display: flex;
    min-height: 2.25rem;
    align-items: center;
    gap: 0.5rem;
}
</style>
