<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useGraph } from '~/composables/use-graph'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { MODES, MOTION_RANGES, type MotionKey } from '~/constants/motions'
import { formatValue } from '~/utils/format-value'
import { sourceNames } from '~/utils/source-names'
import VLimits from '~/components/VLimits.vue'

const props = defineProps<{ name: MotionKey }>()

const { session } = useSession()
const { frame } = usePlayback()
const { link, remove } = useGraph()

const range = computed(() => MOTION_RANGES[props.name])
const input = computed(() => session.value.inputs[props.name])
const names = computed(() => sourceNames(session.value.sources))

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
// Same as pulling a cable, for the keyboard.
const source = computed({
    get: () => input.value?.source ?? '',
    set: next => next ? link(props.name, next) : remove([], [props.name]),
})
const captions = computed<[string, string]>(() => input.value?.isInverted ? ['source au maximum', 'source à zéro'] : ['source à zéro', 'source au maximum'])
</script>

<template>
    <div
        role="group"
        :aria-label="range.label"
        :class="$style.root"
    >
        <Handle
            :id="name"
            type="target"
            :position="Position.Left"
            :class="[$style.handle, input && 'v-handle-linked']"
        />
        <span>
            {{ range.label }}
            <span
                v-if="input || name !== 'wave'"
                :class="$style.value"
            >{{ formatValue(live, range.step) }}</span>
        </span>
        <select
            v-model="source"
            :aria-label="`${range.label}, source`"
        >
            <option value="">
                {{ name === 'wave' ? 'Arrêtée' : MODES.fixed }}
            </option>
            <option
                v-for="{ id } in session.sources"
                :key="id"
                :value="id"
            >
                {{ names[id] }}
            </option>
        </select>
        <template v-if="input">
            <VLimits
                v-model="input.limits"
                :class="$style.control"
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
            :class="$style.control"
            :aria-label="range.label"
            :min="range.min"
            :max="range.max"
            :step="range.step"
        >
    </div>
</template>

<style lang="scss" module>
.root {
    position: relative;
    display: grid;
    align-items: center;
    gap: 0 0.75rem;
    grid-template-columns: 1fr 9.5rem;
}

// Out of the node padding, so that it sits on the edge of the node, level with the name.
.handle {
    top: $control-height * 0.5;
    left: -1rem;
}

.value {
    color: $color-muted;
    font-variant-numeric: tabular-nums;
}

.control {
    grid-column: 1 / -1;
}

// Between the two limits, on the same line.
.invert {
    display: flex;
    min-height: 1.75rem;
    align-items: center;
    margin-top: -1.6rem;
    gap: 0.5rem;
    grid-column: 1 / -1;
    justify-self: center;
}
</style>
