<script setup lang="ts">
import { computed } from 'vue'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { effectLabel, isLinkKey, motionOf, nodeOf, settingLabel, targetsOf, THRESHOLDS, typeOf, EFFECTS, type Condition, type MotionKey } from '~/constants/graph'
import { choiceOf, keysOf, type ChoiceKey } from '~/constants/settings'
import { formatValue } from '~/utils/format-value'
import { sourceNames } from '~/utils/source-names'
import VLimits from '~/components/VLimits.vue'
import VSlider from '~/components/VSlider.vue'

const props = defineProps<{
    name: MotionKey
    captions: [string, string]
    /** `covered`: true, but another one before it applies. */
    status: 'active' | 'covered' | 'off'
    live: number
    isFirst: boolean
    isLast: boolean
    /** Open from the start. */
    isNew: boolean
}>()

defineEmits<{ move: [shift: -1 | 1], copy: [], remove: [] }>()

const condition = defineModel<Condition>({ required: true })

const STATUSES = {
    active: { mark: '●', text: 'En service' },
    covered: { mark: '○', text: 'Vraie, mais une condition au-dessus passe avant' },
    off: { mark: '', text: 'Pas en service' },
}

const { session } = useSession()
const { frame } = usePlayback()

const range = computed(() => motionOf(props.name))
const names = computed(() => sourceNames(session.value))
const choices = computed(() => session.value.effects.flatMap(targetsOf).filter((key): key is ChoiceKey => isLinkKey(key) && key !== 'palette'))
const labelOf = (key: ChoiceKey) => EFFECTS[typeOf(nodeOf(key))].isMultiple ? `${settingLabel(key)} (${effectLabel(nodeOf(key))})` : settingLabel(key)
const optionsOf = (key: ChoiceKey) => choiceOf(key).options as Record<string, string>

const summary = computed(() => {
    const { value } = condition
    if ('source' in value) return `Si ${names.value[value.source]} ${value.isBelow ? '<' : '≥'} ${formatValue(value.threshold, THRESHOLDS.step)}`
    return `Si ${labelOf(value.choice)} ${value.isNot ? '≠' : '='} ${optionsOf(value.choice)[value.option]}`
})

/** Id of a source, or key of a choice: the two never read the same. */
const subject = computed({
    get: () => 'source' in condition.value ? condition.value.source : condition.value.choice,
    set: (next) => {
        const { value } = condition
        const { id, limits } = value
        const choice = choices.value.find(key => key === next)
        if (choice) condition.value = { id, limits, choice, option: session.value.settings[choice] ?? keysOf(optionsOf(choice))[0] ?? '', isNot: false }
        else condition.value = 'source' in value ? { ...value, source: next } : { id, limits, source: next, isBelow: false, threshold: 0.5 }
    },
})
/** `isBelow` or `isNot`. */
const isOpposite = computed({
    get: () => 'source' in condition.value ? condition.value.isBelow : condition.value.isNot,
    set: (next) => {
        const { value } = condition
        condition.value = 'source' in value ? { ...value, isBelow: next } : { ...value, isNot: next }
    },
})
const threshold = computed({
    get: () => 'source' in condition.value ? condition.value.threshold : 0,
    set: (next) => {
        if ('source' in condition.value) condition.value = { ...condition.value, threshold: next }
    },
})
const option = computed({
    get: () => 'choice' in condition.value ? condition.value.option : '',
    set: (next) => {
        if ('choice' in condition.value) condition.value = { ...condition.value, option: next }
    },
})
const limits = computed({
    get: () => condition.value.limits,
    set: (next) => {
        condition.value = { ...condition.value, limits: next }
    },
})
</script>

<template>
    <!-- One open at a time. Browsers without exclusive `details` leave several open, which works too. -->
    <details
        :name="`conditions-${name}`"
        :open="isNew"
        :class="[$style.root, status === 'active' && $style['root--active']]"
    >
        <summary :class="$style.summary">
            <span
                role="img"
                :aria-label="STATUSES[status].text"
                :title="STATUSES[status].text"
            >{{ STATUSES[status].mark }}</span>
            <span>{{ summary }}</span>
            <span :class="$style.limits">{{ formatValue(limits[0], range.step) }} – {{ formatValue(limits[1], range.step) }}</span>
        </summary>
        <div :class="$style.body">
            <div :class="$style.test">
                <select
                    v-model="subject"
                    aria-label="Ce que teste la condition"
                >
                    <optgroup label="Sources">
                        <option
                            v-for="source in session.sources"
                            :key="source.id"
                            :value="source.id"
                        >
                            {{ names[source.id] }}
                        </option>
                    </optgroup>
                    <optgroup label="Choix">
                        <option
                            v-for="key in choices"
                            :key="key"
                            :value="key"
                        >
                            {{ labelOf(key) }}
                        </option>
                    </optgroup>
                </select>
                <select
                    v-model="isOpposite"
                    aria-label="Comparaison"
                >
                    <option :value="false">
                        {{ 'source' in condition ? 'au-dessus de' : 'est' }}
                    </option>
                    <option :value="true">
                        {{ 'source' in condition ? 'en dessous de' : 'n’est pas' }}
                    </option>
                </select>
                <select
                    v-if="'choice' in condition"
                    v-model="option"
                    :class="$style.option"
                    aria-label="Option"
                >
                    <option
                        v-for="(label, key) in optionsOf(condition.choice)"
                        :key="key"
                        :value="key"
                    >
                        {{ label }}
                    </option>
                </select>
            </div>
            <div v-if="'source' in condition">
                <VSlider
                    v-model="threshold"
                    :label="`Seuil : ${formatValue(threshold, THRESHOLDS.step)}`"
                    title="Comparé à ce qu’envoie la source, montré par la barre"
                    v-bind="THRESHOLDS"
                />
                <span
                    :class="$style.level"
                    :style="{ '--level': frame.outputs[condition.source] ?? 0 }"
                />
            </div>
            <div>
                Alors, plage :
                <VLimits
                    v-model="limits"
                    :label="`${range.label}, ${summary}`"
                    :captions="captions"
                    :min="range.min"
                    :max="range.max"
                    :step="range.step"
                    :live="status === 'active' ? live : undefined"
                />
            </div>
            <p v-if="status === 'covered'">
                {{ STATUSES.covered.text }}.
            </p>
            <div :class="$style.actions">
                <button
                    type="button"
                    aria-label="Monter la condition"
                    title="Rendre prioritaire sur la précédente"
                    :disabled="isFirst"
                    @click="$emit('move', -1)"
                >
                    ↑
                </button>
                <button
                    type="button"
                    aria-label="Descendre la condition"
                    title="Laisser passer la suivante avant"
                    :disabled="isLast"
                    @click="$emit('move', 1)"
                >
                    ↓
                </button>
                <button
                    type="button"
                    @click="$emit('copy')"
                >
                    Dupliquer
                </button>
                <button
                    type="button"
                    @click="$emit('remove')"
                >
                    Retirer
                </button>
            </div>
        </div>
    </details>
</template>

<style lang="scss" module>
.root {
    border: 1px solid $color-line;
}

.root--active {
    background: $color-surface;
}

.summary {
    display: grid;
    min-height: 2.25rem;
    align-items: center;
    padding: 0.25rem 0.5rem;
    cursor: pointer;
    gap: 0.5rem;
    grid-template-columns: 0.75rem 1fr auto;
    list-style: none;

    &::-webkit-details-marker {
        display: none;
    }

    .root--active > & {
        font-weight: 600;
    }
}

.limits {
    font-variant-numeric: tabular-nums;

    &::after {
        content: ' ▾';
    }

    .root[open] &::after {
        content: ' ▴';
    }
}

.body {
    display: grid;
    padding: 0.25rem 0.5rem 0.5rem;
    gap: 0.5rem;
}

.test {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: 1fr 1fr;
}

.option {
    grid-column: 1 / -1;
}

.level {
    display: block;
    height: 0.5rem;
    background: $color-line;

    &::before {
        display: block;
        height: 100%;
        background: $color-text;
        content: '';
        transform: scaleX(var(--level));
        transform-origin: left;
    }
}

.actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;

    > button {
        min-height: 2rem;
    }
}
</style>
