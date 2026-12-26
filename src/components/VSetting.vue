<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import type { TargetKey } from '~/constants/graph'
import { sourceNames } from '~/utils/source-names'

const props = defineProps<{
    name: TargetKey
    label: string
    value?: string
    /** What the setting can do without a source. */
    modes: Record<string, string>
    /** One of the modes. A linked source takes over. */
    mode: string
}>()

// Not a model: choosing the current mode again is how the sources are unlinked.
const emit = defineEmits<{ select: [mode: string] }>()

const { session } = useSession()
const { sourcesOf, link, replace, remove } = useGraph()
const names = computed(() => sourceNames(session.value.sources))
const linked = computed(() => sourcesOf(props.name))
const others = computed(() => session.value.sources.filter(({ id }) => !linked.value.includes(id)))

/** The menu does what pulling cables does, for the keyboard. `add:` and `drop:` come before the id of a source. */
const choice = computed({
    get: () => linked.value.length > 1 ? 'several' : linked.value[0] ?? props.mode,
    set: (next) => {
        const [action, source] = next.split(/:(.*)/)
        if (Object.hasOwn(props.modes, next)) emit('select', next)
        else if (source && action === 'add') link({ key: props.name, source })
        else if (source && action === 'drop') remove([], [{ key: props.name, source }])
        else replace({ key: props.name, source: next })
    },
})
</script>

<template>
    <div
        role="group"
        :aria-label="label"
        :class="[$style.root, $slots.inline && $style['root--inline']]"
    >
        <Handle
            :id="name"
            type="target"
            :position="Position.Left"
            :class="[$style.handle, linked.length && 'v-handle-linked']"
        />
        <span>
            {{ label }}
            <span
                v-if="value"
                :class="$style.value"
            >{{ value }}</span>
        </span>
        <slot name="inline" />
        <select
            v-model="choice"
            :aria-label="`${label}, source`"
        >
            <option
                v-for="(text, key) in modes"
                :key="key"
                :value="key"
            >
                {{ text }}
            </option>
            <option
                v-if="linked.length > 1"
                value="several"
                hidden
            >
                {{ linked.length }} sources
            </option>
            <option
                v-for="{ id } in session.sources"
                :key="id"
                :value="id"
            >
                {{ names[id] }}
            </option>
            <optgroup
                v-if="linked.length && others.length"
                label="Ajouter"
            >
                <option
                    v-for="{ id } in others"
                    :key="id"
                    :value="`add:${id}`"
                >
                    + {{ names[id] }}
                </option>
            </optgroup>
            <optgroup
                v-if="linked.length > 1"
                label="Retirer"
            >
                <option
                    v-for="id in linked"
                    :key="id"
                    :value="`drop:${id}`"
                >
                    − {{ names[id] }}
                </option>
            </optgroup>
        </select>
        <div
            v-if="$slots.default"
            :class="$style.control"
        >
            <slot />
        </div>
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

.root--inline {
    grid-template-columns: 3.75rem 1fr 6.75rem;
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
</style>
