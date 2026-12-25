<script setup lang="ts" generic="T extends string">
import { useId, useTemplateRef } from 'vue'

const props = defineProps<{
    label: string
    tabs: Record<T, string>
}>()

const current = defineModel<T>({ required: true })
const id = useId()
const buttons = useTemplateRef('buttons')

// By hand: the native `focusgroup` attribute only exists in Chromium.
function move({ key }: KeyboardEvent) {
    const keys = Object.keys(props.tabs) as T[]
    const index = keys.indexOf(current.value)
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: -1 }[key]
    const tab = next === undefined ? undefined : keys.at(next % keys.length)
    if (!tab) return
    current.value = tab
    buttons.value?.[keys.indexOf(tab)]?.focus()
}
</script>

<template>
    <div
        role="tablist"
        :aria-label="label"
        :class="$style.list"
        @keydown="move"
        @keydown.home.end.prevent
    >
        <button
            v-for="(name, tab) in tabs"
            :id="`${id}-${tab}`"
            :key="tab"
            ref="buttons"
            type="button"
            role="tab"
            :aria-selected="tab === current"
            :tabindex="tab === current ? 0 : -1"
            :class="$style.tab"
            @click="current = tab as T"
        >
            {{ name }}
        </button>
    </div>
    <div
        :key="current"
        role="tabpanel"
        :aria-labelledby="`${id}-${current}`"
        :class="$style.panel"
    >
        <slot :name="current" />
    </div>
</template>

<style lang="scss" module>
.list {
    display: grid;
    border-bottom: 1px solid $color-line;
    grid-auto-columns: 1fr;
    grid-auto-flow: column;
}

.tab {
    position: relative;
    padding: 0;
    border: 0;
    color: $color-muted;

    // Inside the tab: its neighbours would cover an outer outline.
    outline-offset: -3px;

    &[aria-selected='true'] {
        color: $color-text;

        // A border survives forced colours, unlike a background.
        &::after {
            position: absolute;
            border-bottom: 3px solid;
            content: '';
            inset: auto 0 0;
        }
    }
}

.panel {
    display: grid;
    align-content: start;
    padding: 1.25rem;
    gap: 1.5rem;
}
</style>
