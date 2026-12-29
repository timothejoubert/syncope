<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { ACTION_HINTS } from '~/constants/hints'
import { ACTION_STAGES, choiceOf, keysOf, nameOf, type ChoiceKey, type FlatSettings } from '~/constants/settings'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: ChoiceKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const options = computed(() => choiceOf(props.name).options as Record<string, string>)
const isAction = computed(() => nameOf(props.name) === 'effect')
const groups = computed(() => isAction.value ? ACTION_STAGES : [{ label: '', options: keysOf(options.value) }])

// Each choice has its own option type: plain strings let one component handle them all.
const settings = computed(() => session.value.settings as Record<ChoiceKey, string>)
const variations = computed(() => session.value.variations as Record<ChoiceKey, string[] | null>)

const value = computed({
    get: () => settings.value[props.name] ?? '',
    set: (next) => {
        settings.value[props.name] = next
    },
})
const allowed = computed({
    get: () => variations.value[props.name] ?? null,
    set: (next) => {
        // In list order, which is the order a back and forth follows.
        variations.value[props.name] = next && keysOf(options.value).filter(option => next.includes(option))
        if (next?.[0] && !next.includes(value.value)) settings.value[props.name] = next[0]
    },
})
</script>

<template>
    <VSetting
        :name="name"
        :label="choiceOf(name).label"
        :hint="isAction && !allowed ? ACTION_HINTS[value as FlatSettings['effect']] : undefined"
    >
        <template
            v-if="!allowed"
            #inline
        >
            <select
                v-model="value"
                :aria-label="choiceOf(name).label"
            >
                <template
                    v-for="group in groups"
                    :key="group.label"
                >
                    <optgroup
                        v-if="group.label"
                        :label="group.label"
                    >
                        <option
                            v-for="option in group.options"
                            :key="option"
                            :value="option"
                        >
                            {{ options[option] }}
                        </option>
                    </optgroup>
                    <template v-else>
                        <option
                            v-for="option in group.options"
                            :key="option"
                            :value="option"
                        >
                            {{ options[option] }}
                        </option>
                    </template>
                </template>
            </select>
        </template>
        <template
            v-if="allowed"
            #default
        >
            <template
                v-for="group in groups"
                :key="group.label"
            >
                <p v-if="group.label">
                    {{ group.label }}
                </p>
                <div
                    :class="$style.options"
                    role="group"
                    :aria-label="`${choiceOf(name).label}${group.label && `, ${group.label}`} : options permises`"
                >
                    <label
                        v-for="option in group.options"
                        :key="option"
                        :class="[$style.option, frame.settings[name] === option && $style['option--shown']]"
                    >
                        <input
                            v-model="allowed"
                            type="checkbox"
                            :value="option"
                            :disabled="allowed.length === 1 && allowed[0] === option"
                        >
                        {{ options[option] }}
                    </label>
                </div>
            </template>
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
