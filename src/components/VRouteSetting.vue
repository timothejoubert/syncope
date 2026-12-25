<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { createRoute, ROUTE_RANGES, SIGNALS, type RouteKey, type SignalKey } from '~/constants/signals'
import VLimits from '~/components/VLimits.vue'

const props = defineProps<{ name: RouteKey }>()

const { session, setRange } = useSession()
const { frame } = usePlayback()

const range = computed(() => ROUTE_RANGES[props.name])
const route = computed(() => session.value.routes[props.name])
const live = computed(() => props.name === 'wave' ? frame.value.pulse : frame.value.settings[props.name])

/** The wave has no value of its own: without a signal, it stops. */
const fixedValue = computed({
    get: () => props.name === 'wave' ? null : session.value.settings[props.name],
    set: (next) => {
        if (props.name !== 'wave' && next !== null) setRange(props.name, next)
    },
})
const signal = computed({
    get: () => route.value?.signal ?? null,
    set: (next: SignalKey | null) => {
        const { settings, routes } = session.value
        if (next && route.value) route.value.signal = next
        // Starts from the value on screen, so that mapping a setting does not make the image jump.
        else routes[props.name] = next && createRoute(props.name, next, props.name === 'wave' ? 0 : settings[props.name])
    },
})
</script>

<template>
    <div
        role="group"
        :aria-label="range.label"
        :class="$style.root"
    >
        <span :class="$style.name">
            <strong :class="$style.label">{{ range.label }}</strong>
            {{ route ? '' : fixedValue?.toLocaleString('fr') }}
        </span>
        <select
            v-model="signal"
            :aria-label="`${range.label}, signal`"
        >
            <option :value="null">
                {{ fixedValue === null ? 'Aucune' : 'Fixe' }}
            </option>
            <option
                v-for="({ label }, key) in SIGNALS"
                :key="key"
                :value="key"
            >
                {{ label }}
            </option>
        </select>
        <div
            v-if="route"
            :class="$style.action"
        >
            <VLimits
                v-model="route.limits"
                :label="range.label"
                :captions="route.isInverted ? ['Au plus fort', 'Au silence'] : ['Au silence', 'Au plus fort']"
                :min="range.min"
                :max="range.max"
                :step="range.step"
                :live="live"
            />
            <label :class="$style.invert">
                <input
                    v-model="route.isInverted"
                    type="checkbox"
                >
                Inverser
            </label>
        </div>
        <input
            v-else-if="fixedValue !== null"
            v-model.number="fixedValue"
            type="range"
            :class="$style.action"
            :aria-label="`${range.label}, valeur fixe`"
            :min="range.min"
            :max="range.max"
            :step="range.step"
        >
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    align-items: center;
    border-top: 1px solid $color-surface;
    gap: 0.5rem 1rem;
    grid-template-columns: 1fr 1fr;
    padding-block: 0.75rem;
}

.name {
    font-variant-numeric: tabular-nums;
}

.label {
    font-weight: 600;
}

.action {
    grid-column: 1 / -1;
}

.invert {
    display: flex;
    width: fit-content;
    min-height: 2.25rem;
    align-items: center;
    gap: 0.5rem;
}
</style>
