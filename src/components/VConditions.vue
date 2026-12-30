<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { FADES, motionOf, type Condition, type MotionKey } from '~/constants/graph'
import VCondition from '~/components/VCondition.vue'
import VSlider from '~/components/VSlider.vue'

const props = defineProps<{
    name: MotionKey
    captions: [string, string]
    live: number
}>()

const { session } = useSession()
const { frame } = usePlayback()
const { addCondition, removeCondition, moveCondition } = useGraph()

const input = computed(() => session.value.inputs[props.name])
const verdict = computed(() => frame.value.verdicts[props.name])
const fade = computed({
    get: () => input.value?.fade ?? FADES.initial,
    set: (next) => {
        if (input.value) input.value.fade = next
    },
})

const added = ref<string | null>(null)
function add(copied?: Condition) {
    added.value = addCondition(props.name, copied)
}

function statusOf(id: string) {
    if (verdict.value?.active === id) return 'active'
    return verdict.value?.held.includes(id) ? 'covered' : 'off'
}
</script>

<template>
    <div
        v-if="input"
        role="group"
        :aria-label="`Conditions de ${motionOf(name).label}`"
        :class="$style.root"
    >
        <template v-if="input.conditions?.length">
            <VCondition
                v-for="(condition, i) in input.conditions"
                :key="condition.id"
                v-model="input.conditions[i]!"
                :name="name"
                :captions="captions"
                :status="statusOf(condition.id)"
                :live="live"
                :is-first="i === 0"
                :is-last="i === input.conditions.length - 1"
                :is-new="condition.id === added"
                @move="moveCondition(name, i, $event)"
                @copy="add(condition)"
                @remove="removeCondition(name, condition.id)"
            />
            <VSlider
                v-model="fade"
                :label="`Passage : ${fade.toLocaleString('fr')} s`"
                title="Le temps que met la plage à devenir celle d’une autre condition"
                :min="FADES.min"
                :max="FADES.max"
                :step="FADES.step"
            />
        </template>
        <button
            type="button"
            :class="$style.add"
            title="Donner une autre plage quand une source ou un choix remplit une condition"
            @click="add()"
        >
            + Condition
        </button>
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    padding-top: 0.25rem;
    gap: 0.25rem;
}

.add {
    min-height: 2rem;
    justify-self: start;
}
</style>
