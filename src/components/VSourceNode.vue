<script setup lang="ts">
import { computed, ref } from 'vue'
import { useMusic } from '~/composables/use-music'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import VSlider from '~/components/VSlider.vue'
import VTempo from '~/components/VTempo.vue'
import { CURVES, CYCLES, EVERY, SMOOTHING, THRESHOLDS, type Source } from '~/constants/graph'
import { CURVE_HINTS, SIGNAL_HINTS } from '~/constants/hints'
import { SECONDS } from '~/constants/motions'
import { DRUMS, LEVELS } from '~/constants/signals'
import { clamp } from '~/utils/clamp'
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
const { tempo } = useMusic()

const isLinkedToChoice = computed(() => Object.values(session.value.links).some(ids => ids.includes(props.source.id)))

// Open at once when it holds something, so nothing acts unseen.
const isDetailed = ref(props.source.type === 'sound' && (props.source.smoothing > SMOOTHING.min || props.source.every > EVERY.min))

/** Level at which the linked choices change: the trigger applies to what is left between the thresholds. */
const trigger = computed(() => {
    const { source } = props
    if (source.type !== 'sound' || !isLinkedToChoice.value) return undefined
    const [low, high] = source.thresholds
    return low + TRIGGER * (high - low)
})

function setEvery({ target }: Event) {
    const input = target as HTMLInputElement
    const { source } = props
    // The source is the session's own object.

    if (source.type === 'sound') source.every = clamp(Math.round(input.valueAsNumber || EVERY.min), EVERY.min, EVERY.max)
    if (source.type === 'sound') input.valueAsNumber = source.every
}
</script>

<template>
    <VNode
        :id="source.id"
        :label="label"
        :is-selected="isSelected"
        is-removable
        @remove="$emit('remove')"
    >
        <template
            v-if="source.type === 'sound'"
            #actions
        >
            <button
                type="button"
                :class="$style.more"
                :aria-expanded="isDetailed"
                :aria-label="`Lissage et changement des choix de ${label}`"
                title="Lissage et changement des choix"
                @click="isDetailed = !isDetailed"
            >
                ⋯
            </button>
        </template>
        <!-- The source is the session's own object: its controls edit it in place. -->
        <!-- eslint-disable vue/no-mutating-props -->
        <template v-if="source.type === 'sound'">
            <label
                :class="$style.field"
                :title="SIGNAL_HINTS[source.signal]"
            >
                Signal
                <select v-model="source.signal">
                    <optgroup label="Spectre">
                        <option
                            v-for="(signal, key) in LEVELS"
                            :key="key"
                            :value="key"
                        >
                            {{ signal.label }}
                        </option>
                    </optgroup>
                    <optgroup label="Batterie">
                        <option
                            v-for="(signal, key) in DRUMS"
                            :key="key"
                            :value="key"
                        >
                            {{ signal.label }}
                        </option>
                    </optgroup>
                </select>
            </label>
            <p v-if="tempo.hasFailed && Object.hasOwn(DRUMS, source.signal)">
                Reconnaissance indisponible
            </p>
            <div>
                <VLimits
                    v-model="source.thresholds"
                    label="Seuils"
                    :captions="['minimum', 'maximum']"
                    v-bind="THRESHOLDS"
                    :live="frame.heard[source.id] ?? 0"
                    :mark="trigger"
                />
                <p
                    :class="$style.caption"
                    title="Sous le minimum, la source envoie 0 ; au-dessus du maximum, elle envoie 1"
                    aria-hidden="true"
                >
                    Seuils
                </p>
            </div>
            <template v-if="isDetailed">
                <VSlider
                    v-model="source.smoothing"
                    :label="`Lissage : ${source.smoothing.toLocaleString('fr')} s`"
                    v-bind="SMOOTHING"
                    title="Le temps que met la source à redescendre quand le son baisse"
                />
                <!-- Memoised: the node renders on every frame, which would erase what is being typed. -->
                <label
                    v-memo="[source.every, isLinkedToChoice]"
                    :class="[$style.every, !isLinkedToChoice && $style['every--off']]"
                    title="Un coup compte quand le son atteint le trait vertical des seuils, puis redescend"
                >
                    Change le choix tous les
                    <input
                        type="number"
                        :min="EVERY.min"
                        :max="EVERY.max"
                        :value="source.every"
                        :disabled="!isLinkedToChoice"
                        :aria-describedby="isLinkedToChoice ? undefined : `${source.id}-every`"
                        @change="setEvery"
                    >
                    {{ source.every > 1 ? 'coups' : 'coup' }}
                </label>
                <p
                    v-if="!isLinkedToChoice"
                    :id="`${source.id}-every`"
                    :class="$style.unused"
                >
                    Sert seulement si la source est reliée à un choix, comme Forme ou Palette.
                </p>
            </template>
        </template>
        <template v-else-if="source.type === 'rhythm'">
            <label
                :class="$style.field"
                :title="CURVE_HINTS[source.curve]"
            >
                Courbe
                <select v-model="source.curve">
                    <option
                        v-for="(name, key) in CURVES"
                        :key="key"
                        :value="key"
                    >
                        {{ name }}
                    </option>
                </select>
            </label>
            <label
                :class="$style.field"
                title="Le nombre de temps entre deux départs"
            >
                Cycle
                <select v-model="source.beats">
                    <option
                        v-for="[beats, name] in CYCLES"
                        :key="beats"
                        :value="beats"
                    >
                        {{ name }}
                    </option>
                </select>
            </label>
            <VTempo />
        </template>
        <label
            v-else
            :class="$style.seconds"
            title="Le nombre de secondes d’un trajet, d’une valeur à la suivante"
        >
            Durée : {{ source.seconds.toLocaleString('fr') }} s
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
.field {
    display: grid;
    align-items: center;
    gap: 0.5rem;
    grid-template-columns: 3.25rem 1fr;
}

.seconds {
    font-variant-numeric: tabular-nums;
}

// Between the two values, on the same line.
.caption {
    margin-top: -1.3rem;
    text-align: center;
}

.more {
    width: 1.75rem;
    min-height: 2.25rem;
    padding: 0;
    border: 0;
    background: none;
    line-height: 1;

    &[aria-expanded='true'] {
        background: $color-line;
    }
}

.every {
    display: grid;
    align-items: center;
    gap: 0.5rem;
    grid-template-columns: 1fr 3.25rem auto;
}

.every--off,
.unused {
    color: $color-muted;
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
