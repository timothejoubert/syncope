<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { usePlayback } from '~/composables/use-playback'
import type { Source } from '~/constants/graph'
import { SECONDS } from '~/constants/motions'
import { SIGNALS } from '~/constants/signals'
import VNode from '~/components/VNode.vue'

defineProps<{
    source: Source
    label: string
    isSelected: boolean
}>()

defineEmits<{ remove: [] }>()

const { frame } = usePlayback()
</script>

<template>
    <VNode
        :class="$style.root"
        :label="label"
        :is-selected="isSelected"
        is-removable
        @remove="$emit('remove')"
    >
        <!-- The source is the session's own object: its controls edit it in place. -->
        <!-- eslint-disable vue/no-mutating-props -->
        <select
            v-if="source.type === 'sound'"
            v-model="source.signal"
            aria-label="Signal"
        >
            <option
                v-for="(signal, key) in SIGNALS"
                :key="key"
                :value="key"
            >
                {{ signal.label }}
            </option>
        </select>
        <label
            v-else
            :class="$style.seconds"
        >
            Trajet : {{ source.seconds.toLocaleString('fr') }} s
            <input
                v-model.number="source.seconds"
                type="range"
                :min="SECONDS.min"
                :max="SECONDS.max"
                :step="SECONDS.step"
            >
        </label>
        <!-- eslint-enable vue/no-mutating-props -->
        <span
            :class="$style.level"
            :style="{ '--level': frame.outputs[source.id] ?? 0 }"
        />
        <Handle
            type="source"
            :position="Position.Right"
        />
    </VNode>
</template>

<style lang="scss" module>
.root {
    width: 13rem;
}

.seconds {
    font-variant-numeric: tabular-nums;
}

.level {
    height: 0.5rem;
    background: $color-surface;

    &::before {
        display: block;
        height: 100%;
        background: $color-text;
        content: '';
        transform: scaleX(var(--level));
        transform-origin: left;
    }
}
</style>
