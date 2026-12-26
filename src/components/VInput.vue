<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { MODES, MOTION_RANGES, type MotionKey } from '~/constants/motions'
import { formatValue } from '~/utils/format-value'
import VLimits from '~/components/VLimits.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: MotionKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const { link, fix } = useGraph()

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
const mode = computed({
    get: () => input.value?.source ?? 'fixed',
    set: next => next === 'fixed' ? fix(props.name) : link(props.name, next),
})
const captions = computed<[string, string]>(() => input.value?.isInverted ? ['source au maximum', 'source à zéro'] : ['source à zéro', 'source au maximum'])
</script>

<template>
    <VSetting
        v-model="mode"
        :name="name"
        :label="range.label"
        :value="input || name !== 'wave' ? formatValue(live, range.step) : undefined"
        :modes="{ fixed: name === 'wave' ? 'Arrêtée' : MODES.fixed }"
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
            <label :class="$style.invert">
                <input
                    v-model="input.isInverted"
                    type="checkbox"
                >
                Inverser
            </label>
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
// Between the two limits, on the same line.
.invert {
    display: flex;
    width: fit-content;
    min-height: 1.75rem;
    align-items: center;
    margin: -1.6rem auto 0;
    gap: 0.5rem;
}
</style>
