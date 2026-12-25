<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { RANGES } from '~/constants/settings'
import { minStrength, ROUTE_KEYS, SIGNALS, type RouteKey } from '~/constants/signals'
import VSlider from '~/components/VSlider.vue'

const { session } = useSession()
const { frame } = usePlayback()

const labelOf = (key: RouteKey) => key === 'wave' ? 'Onde depuis le centre' : RANGES[key].label

function percent(key: RouteKey) {
    const { signal, strength } = session.value.routes[key]
    if (!signal) return ''
    const value = Math.round(strength * 100)
    return `${value > 0 ? '+' : ''}${value} %`
}

const gauges = computed(() => ROUTE_KEYS.map((key) => {
    if (key === 'wave') return { base: 0, now: frame.value.pulse }
    const { min, max } = RANGES[key]
    const share = (value: number) => (value - min) / (max - min)
    return { base: share(session.value.settings[key]), now: share(frame.value.settings[key]) }
}).map(({ base, now }) => ({ '--base': base, '--from': Math.min(base, now), '--size': Math.abs(now - base) })))
</script>

<template>
    <div :class="$style.root">
        <p>Chaque réglage peut suivre un signal. Une force positive l'augmente avec le son, une force négative le diminue. Le trait marque la valeur du curseur, la barre ce que le son y change.</p>
        <VSlider
            v-model="session.reactivity"
            label="Réactivité, de douce à nerveuse"
            :min="0"
            :max="1"
            :step="0.05"
        />
        <ul :class="$style.routes">
            <li
                v-for="(key, i) in ROUTE_KEYS"
                :key="key"
                :class="$style.route"
                role="group"
                :aria-label="labelOf(key)"
            >
                <span :class="$style.name">{{ labelOf(key) }} <span>{{ percent(key) }}</span></span>
                <label :class="$style.signal">
                    Signal
                    <select v-model="session.routes[key].signal">
                        <option :value="null">Aucun</option>
                        <option
                            v-for="({ label }, signal) in SIGNALS"
                            :key="signal"
                            :value="signal"
                        >{{ label }}</option>
                    </select>
                </label>
                <VSlider
                    v-model="session.routes[key].strength"
                    label="Force"
                    :min="minStrength(key)"
                    :max="1"
                    :step="0.05"
                    :disabled="!session.routes[key].signal"
                />
                <span
                    :class="$style.gauge"
                    :style="gauges[i]"
                    aria-hidden="true"
                />
            </li>
        </ul>
    </div>
</template>

<style lang="scss" module>
.root,
.routes {
    display: grid;
    gap: 1.25rem;
}

.route {
    display: grid;
    gap: 0.4rem 1rem;
    grid-template-columns: 1fr 1fr;
}

.name {
    display: flex;
    justify-content: space-between;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    grid-column: 1 / -1;
}

.signal {
    font-size: 0.9rem;
}

.gauge {
    position: relative;
    height: 0.5rem;
    background: rgb(255 211 205 / 18%);
    grid-column: 1 / -1;

    &::before {
        position: absolute;
        left: calc(var(--from) * 100%);
        width: calc(var(--size) * 100%);
        background: $color-violet;
        content: '';
        inset-block: 0;
    }

    &::after {
        position: absolute;
        left: calc(var(--base) * (100% - 3px));
        width: 3px;
        background: $color-pink;
        content: '';
        inset-block: -0.2rem;
    }
}
</style>
