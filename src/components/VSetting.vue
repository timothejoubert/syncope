<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import { isLinkKey, type TargetKey } from '~/constants/graph'
import { sourceNames } from '~/utils/source-names'
import VConnector from '~/components/VConnector.vue'

const props = defineProps<{
    name: TargetKey
    label: string
    value?: string
}>()

const { session } = useSession()
const { sourcesOf, vary } = useGraph()
const linked = computed(() => {
    const names = sourceNames(session.value.sources)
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
        <span>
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
        <label
            v-else-if="isLinkKey(name)"
            :class="$style.vary"
            title="Le bouton Hasard peut le changer"
        >
            <input
                type="checkbox"
                :checked="session.variations[name] !== null"
                @change="vary(name, ($event.target as HTMLInputElement).checked)"
            >
            Varier
        </label>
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

    grid-template-columns: 3.75rem 1fr auto;
}

// Out of the node padding, so that it sits on the edge of the node, level with the name.
.connector {
    top: calc(var(--v-setting-height) / 2);
    left: -1rem;
}

.value {
    color: $color-muted;
    font-variant-numeric: tabular-nums;
}

.linked {
    color: $color-muted;
    text-align: right;
}

.vary {
    display: flex;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.5rem;
    justify-self: end;
}

.control {
    grid-column: 1 / -1;
}
</style>
