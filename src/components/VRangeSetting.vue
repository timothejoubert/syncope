<script setup lang="ts">
import { computed } from 'vue'
import { useSession } from '~/composables/use-session'
import { RANGES, type RangeKey } from '~/constants/settings'
import { SIGNALS } from '~/constants/signals'
import { clamp } from '~/utils/clamp'
import { holding } from '~/utils/variations'
import VLimits from '~/components/VLimits.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{ name: RangeKey }>()

const { session } = useSession()
const range = computed(() => RANGES[props.name])
const route = computed(() => session.value.routes[props.name])

const value = computed({
    get: () => session.value.settings[props.name],
    set: (next) => {
        session.value.settings[props.name] = next
        const limits = session.value.variations[props.name]
        if (limits) session.value.variations[props.name] = holding(limits, next)
    },
})
const limits = computed({
    get: () => session.value.variations[props.name],
    set: (next) => {
        session.value.variations[props.name] = next
        if (next) session.value.settings[props.name] = clamp(value.value, ...next)
    },
})
const varies = computed({
    get: () => limits.value !== null,
    set: (on) => {
        const { min, max, spread } = range.value
        limits.value = on ? holding([...(spread ?? [min, max])], value.value) : null
    },
})
</script>

<template>
    <p
        v-if="route"
        :class="$style.mapped"
    >
        <strong>{{ range.label }}</strong>
        suit : {{ SIGNALS[route.signal].label }}, de {{ route.limits[0].toLocaleString('fr') }} à {{ route.limits[1].toLocaleString('fr') }}. Se règle dans Son.
    </p>
    <VSetting
        v-else
        v-model:varies="varies"
        :label="range.label"
        :value="value.toLocaleString('fr')"
    >
        <input
            v-model.number="value"
            type="range"
            :aria-label="range.label"
            :min="range.min"
            :max="range.max"
            :step="range.step"
        >
        <template #variation>
            <VLimits
                v-if="limits"
                v-model="limits"
                :label="range.label"
                :captions="['Hasard min', 'Hasard max']"
                :min="range.min"
                :max="range.max"
                :step="range.step"
            />
        </template>
    </VSetting>
</template>

<style lang="scss" module>
.mapped {
    color: $color-muted;

    > strong {
        color: $color-text;
        font-weight: 600;
    }
}
</style>
