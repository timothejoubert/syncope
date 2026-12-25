<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { createMotion, MODES, MOTION_RANGES, SECONDS, type Mode, type Motion, type MotionKey } from '~/constants/motions'
import { SIGNALS } from '~/constants/signals'
import { formatValue } from '~/utils/format-value'
import VLimits from '~/components/VLimits.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: MotionKey }>()

const { session } = useSession()
const { frame } = usePlayback()

const range = computed(() => MOTION_RANGES[props.name])
const motion = computed<Motion | null>(() => session.value.motions[props.name])
// The wave has no value of its own: without sound, it stops.
const modes = computed(() => props.name === 'wave' ? { fixed: 'Arrêtée', sound: MODES.sound } : MODES)

const value = computed({
    get: () => props.name === 'wave' ? 0 : session.value.settings[props.name],
    set: (next) => {
        if (props.name !== 'wave') session.value.settings[props.name] = next
    },
})
const live = computed(() => {
    if (!motion.value) return value.value
    return props.name === 'wave' ? frame.value.pulse : frame.value.settings[props.name]
})
const mode = computed<Mode>({
    get: () => motion.value?.mode ?? 'fixed',
    set: (next) => {
        const motions = session.value.motions as Record<MotionKey, Motion | null>
        motions[props.name] = next === 'fixed' ? null : createMotion(props.name, next, value.value, motion.value)
    },
})
const captions = computed<[string, string]>(() => {
    if (motion.value?.mode !== 'sound') return ['minimum', 'maximum']
    return motion.value.isInverted ? ['au plus fort', 'au silence'] : ['au silence', 'au plus fort']
})
</script>

<template>
    <VSetting
        v-model="mode"
        :label="range.label"
        :value="name === 'wave' && !motion ? undefined : formatValue(live, range.step)"
        :modes="modes"
    >
        <VLimits
            v-if="motion"
            v-model="motion.limits"
            :label="range.label"
            :captions="captions"
            :min="range.min"
            :max="range.max"
            :step="range.step"
            :live="live"
        />
        <input
            v-else-if="name !== 'wave'"
            v-model.number="value"
            type="range"
            :aria-label="range.label"
            :min="range.min"
            :max="range.max"
            :step="range.step"
        >
        <template
            v-if="motion"
            #options
        >
            <div
                v-if="motion.mode === 'sound'"
                :class="$style.options"
            >
                <select
                    v-model="motion.signal"
                    :aria-label="`${range.label}, signal`"
                >
                    <option
                        v-for="({ label }, key) in SIGNALS"
                        :key="key"
                        :value="key"
                    >
                        {{ label }}
                    </option>
                </select>
                <label :class="$style.invert">
                    <input
                        v-model="motion.isInverted"
                        type="checkbox"
                    >
                    Inverser
                </label>
            </div>
            <label
                v-else
                :class="$style.options"
            >
                <input
                    v-model.number="motion.seconds"
                    type="range"
                    :min="SECONDS.min"
                    :max="SECONDS.max"
                    :step="SECONDS.step"
                >
                <span :class="$style.seconds">Trajet : {{ motion.seconds.toLocaleString('fr') }} s</span>
            </label>
        </template>
    </VSetting>
</template>

<style lang="scss" module>
.options {
    display: grid;
    align-items: center;
    gap: 0.75rem;
    grid-template-columns: 1fr 7.5rem;
}

.invert {
    display: flex;
    min-height: $control-height;
    align-items: center;
    gap: 0.5rem;
}

.seconds {
    font-variant-numeric: tabular-nums;
}
</style>
