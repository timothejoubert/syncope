<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import { isLinkKey, type TargetKey } from '~/constants/graph'
import { SETTING_HINTS } from '~/constants/hints'
import { nameOf } from '~/constants/settings'
import { sourceNames } from '~/utils/source-names'
import VConnector from '~/components/VConnector.vue'

const props = defineProps<{
    name: TargetKey
    label: string
    value?: string
    /** Instead of the explanation of the setting. */
    hint?: string
}>()

const { session } = useSession()
const { sourcesOf } = useGraph()
const linked = computed(() => {
    const names = sourceNames(session.value)
    return sourcesOf(props.name).map(id => names[id]).join(', ')
})
</script>

<template>
    <div
        role="group"
        :aria-label="label"
        :class="[$style.root, $slots.inline && $style['root--inline']]"
    >
        <VConnector
            :end="{ key: name }"
            :label="linked ? `Relier ${label}, relié à ${linked}` : `Relier ${label}`"
            :is-linked="linked !== ''"
            :class="$style.connector"
        />
        <span
            :title="hint ?? SETTING_HINTS[nameOf(name) as keyof typeof SETTING_HINTS]"
        >
            {{ label }}
            <span
                v-if="value"
                :class="$style.value"
            >{{ value }}</span>
        </span>
        <slot name="inline" />
        <!-- Several sources on a value have a line each, below. -->
        <span
            v-if="linked && (isLinkKey(name) || sourcesOf(name).length === 1)"
            :class="$style.linked"
        >{{ linked }}</span>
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
    --v-setting-height: 1.75rem;

    position: relative;
    display: grid;
    align-items: center;
    gap: 0 0.75rem;
    grid-template-columns: auto 1fr;
    grid-template-rows: minmax(var(--v-setting-height), auto);
}

.root--inline {
    --v-setting-height: #{$control-height};

    grid-template-columns: 5rem 1fr;
}

// Out of the node padding, so that it sits on the edge of the node, level with the name.
.connector {
    top: calc(var(--v-setting-height) / 2);
    left: -1rem;
}

.root > [title] {
    width: fit-content;
}

.value {
    color: $color-muted;
    font-variant-numeric: tabular-nums;
}

.linked {
    color: $color-muted;
    text-align: right;
}

.control {
    grid-column: 1 / -1;
}
</style>
