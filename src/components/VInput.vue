<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { isLevel, motionOf, nodeOf, WEIGHTS, type MotionKey } from '~/constants/graph'
import type { WaveId } from '~/constants/settings'
import { formatValue } from '~/utils/format-value'
import { sourceNames } from '~/utils/source-names'
import VConditions from '~/components/VConditions.vue'
import VLimits from '~/components/VLimits.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: MotionKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const names = computed(() => sourceNames(session.value))

const range = computed(() => motionOf(props.name))
const input = computed(() => session.value.inputs[props.name])

// A wave has no level of its own: without a source, it stops.
const value = computed({
    get: () => isLevel(props.name) ? 0 : session.value.settings[props.name] ?? 0,
    set: (next) => {
        if (!isLevel(props.name)) session.value.settings[props.name] = next
    },
})
const live = computed(() => {
    if (!input.value) return value.value
    return (isLevel(props.name) ? frame.value.pulses[nodeOf(props.name) as WaveId] : frame.value.settings[props.name]) ?? 0
})
/** With a single source, inverting swaps the limits. With several, each one has its own. */
const only = computed(() => input.value?.parts.length === 1 ? input.value.parts[0] : undefined)
const captions = computed<[string, string]>(() => only.value?.isInverted ? ['source au maximum', 'source à zéro'] : ['source à zéro', 'source au maximum'])
</script>

<template>
    <VSetting
        :name="name"
        :label="range.label"
        :value="input || !isLevel(name) ? formatValue(live, range.step) : 'arrêtée'"
    >
        <template v-if="input">
            <VLimits
                v-model="input.limits"
                :label="range.label"
                :captions="captions"
                :min="range.min"
                :max="range.max"
                :step="range.step"
                :live="frame.verdicts[name]?.active ? undefined : live"
            />
            <label
                v-if="only"
                :class="[$style.invert, $style['invert--centered']]"
                title="Quand la source envoie 0, la valeur est au maximum"
            >
                <input
                    v-model="only.isInverted"
                    type="checkbox"
                >
                Inverser
            </label>
            <ul v-else>
                <li
                    v-for="part in input.parts"
                    :key="part.source"
                    :class="$style.part"
                >
                    <span>{{ names[part.source] }}</span>
                    <input
                        v-model.number="part.weight"
                        type="range"
                        :aria-label="`${range.label}, part de ${names[part.source]}`"
                        :min="WEIGHTS.min"
                        :max="WEIGHTS.max"
                        :step="WEIGHTS.step"
                    >
                    <label :class="$style.invert">
                        <input
                            v-model="part.isInverted"
                            type="checkbox"
                        >
                        Inverser
                    </label>
                </li>
            </ul>
            <VConditions
                :name="name"
                :captions="captions"
                :live="live"
            />
        </template>
        <input
            v-else-if="!isLevel(name)"
            v-model.number="value"
            type="range"
            :aria-label="range.label"
            :min="range.min"
            :max="range.max"
            :step="range.step"
        >
    </VSetting>
</template>

<style lang="scss" module>
.invert {
    display: flex;
    width: fit-content;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.5rem;
}

// Between the two limits, on the same line.
.invert--centered {
    margin: -1.6rem auto 0;
}

.part {
    display: grid;
    align-items: center;
    gap: 0.75rem;
    grid-template-columns: 6.5rem 1fr auto;

    > input {
        height: 2rem;
    }
}
</style>
