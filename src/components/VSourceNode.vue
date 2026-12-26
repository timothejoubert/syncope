<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { LINK_KEYS, THRESHOLDS, type Source } from '~/constants/graph'
import { SECONDS } from '~/constants/motions'
import { SIGNALS } from '~/constants/signals'
import { TRIGGER } from '~/utils/track-choices'
import VConnector from '~/components/VConnector.vue'
import VLimits from '~/components/VLimits.vue'
import VNode from '~/components/VNode.vue'

const props = defineProps<{
    source: Source
    label: string
    isSelected: boolean
}>()

defineEmits<{ remove: [] }>()

const { frame } = usePlayback()
const { session } = useSession()

/** Level at which the linked choices change: the trigger applies to what is left between the thresholds. */
const trigger = computed(() => {
    const { source } = props
    if (source.type !== 'sound' || !LINK_KEYS.some(key => session.value.links[key].includes(source.id))) return undefined
    const [low, high] = source.thresholds
    return low + TRIGGER * (high - low)
})
</script>

<template>
    <VNode
        :id="source.id"
        :label="label"
        :is-selected="isSelected"
        is-removable
        @remove="$emit('remove')"
    >
        <!-- The source is the session's own object: its controls edit it in place. -->
        <!-- eslint-disable vue/no-mutating-props -->
        <template v-if="source.type === 'sound'">
            <select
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
            <div>
                <VLimits
                    v-model="source.thresholds"
                    label="Seuils"
                    :captions="['minimum', 'maximum']"
                    v-bind="THRESHOLDS"
                    :live="frame.levels[source.signal]"
                    :mark="trigger"
                />
                <p
                    :class="$style.caption"
                    aria-hidden="true"
                >
                    Seuils
                </p>
            </div>
        </template>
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
        <template #connectors>
            <VConnector
                :end="{ source: source.id }"
                :label="`Relier ${label}`"
            />
        </template>
    </VNode>
</template>

<style lang="scss" module>
.seconds {
    font-variant-numeric: tabular-nums;
}

// Between the two values, on the same line.
.caption {
    margin-top: -1.3rem;
    text-align: center;
}

.level {
    position: relative;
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
