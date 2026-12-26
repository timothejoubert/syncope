<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useSession } from '~/composables/use-session'
import type { TargetKey } from '~/constants/graph'
import { sourceNames } from '~/utils/source-names'

const props = defineProps<{
    name: TargetKey
    label: string
    value?: string
    /** What the setting can do without a source. */
    modes: Record<string, string>
}>()

/** One of the modes, or the id of a source: same as pulling a cable, for the keyboard. */
const mode = defineModel<string>({ required: true })

const { session } = useSession()
const names = computed(() => sourceNames(session.value.sources))
const isLinked = computed(() => !Object.hasOwn(props.modes, mode.value))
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
            :class="[$style.handle, isLinked && 'v-handle-linked']"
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
            v-model="mode"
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
                v-for="{ id } in session.sources"
                :key="id"
                :value="id"
            >
                {{ names[id] }}
            </option>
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
