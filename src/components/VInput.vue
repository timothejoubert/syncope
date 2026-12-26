<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { WEIGHTS } from '~/constants/graph'
import { MODES, MOTION_RANGES, type MotionKey } from '~/constants/motions'
import { formatValue } from '~/utils/format-value'
import { sourceNames } from '~/utils/source-names'
import VLimits from '~/components/VLimits.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: MotionKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const { fix } = useGraph()
const names = computed(() => sourceNames(session.value.sources))

const range = computed(() => MOTION_RANGES[props.name])
const input = computed(() => session.value.inputs[props.name])

// The wave has no value of its own: without a source, it stops.
const value = computed({
    get: () => props.name === 'wave' ? 0 : session.value.settings[props.name],
    set: (next) => {
        if (props.name !== 'wave') session.value.settings[props.name] = next
    },
})
const live = computed(() => {
    if (!input.value) return value.value
    return props.name === 'wave' ? frame.value.pulse : frame.value.settings[props.name]
})
/** With a single source, inverting swaps the limits. With several, each one has its own. */
const only = computed(() => input.value?.parts.length === 1 ? input.value.parts[0] : undefined)
const captions = computed<[string, string]>(() => only.value?.isInverted ? ['source au maximum', 'source à zéro'] : ['source à zéro', 'source au maximum'])
</script>

<template>
    <VSetting
        mode="fixed"
        :name="name"
        :label="range.label"
        :value="input || name !== 'wave' ? formatValue(live, range.step) : undefined"
        :modes="{ fixed: name === 'wave' ? 'Arrêtée' : MODES.fixed }"
        @select="fix(name)"
    >
        <template v-if="input">
            <VLimits
                v-model="input.limits"
                :label="range.label"
                :captions="captions"
                :min="range.min"
                :max="range.max"
                :step="range.step"
                :live="live"
            />
            <label
                v-if="only"
                :class="[$style.invert, $style['invert--centered']]"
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
        </template>
        <input
            v-else-if="name !== 'wave'"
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
