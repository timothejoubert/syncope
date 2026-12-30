<script setup lang="ts">
import { computed } from 'vue'
import { getBezierPath, type Position } from '@vue-flow/core'

const props = defineProps<{
    sourceX: number
    sourceY: number
    targetX: number
    targetY: number
    sourcePosition: Position
    targetPosition: Position
    isSelected?: boolean
    /** One of its two nodes is disabled. */
    isOff?: boolean
}>()

const path = computed(() => getBezierPath(props)[0])
</script>

<template>
    <!-- The dark casing keeps the cable readable over any image. -->
    <path
        :d="path"
        :class="$style.casing"
    />
    <path
        :d="path"
        :class="[$style.root, isSelected && $style['root--selected'], isOff && $style['root--off']]"
    />
    <!-- Wide and invisible: a thin line is hard to click. -->
    <path
        :d="path"
        :class="[$style.target, isSelected && $style['target--off']]"
    />
</template>

<style lang="scss" module>
.casing,
.root,
.target {
    fill: none;
    pointer-events: none;
    stroke-linecap: round;
}

.casing {
    stroke: $color-ground;
    stroke-width: 8;
}

.root {
    stroke: $color-text;
    stroke-width: 2.5;
}

:global(.vue-flow__edge:focus-visible) .root,
.root--selected {
    stroke-width: 5;
}

.root--off {
    stroke-dasharray: 2 8;
}

.target {
    pointer-events: stroke;
    stroke: transparent;
    stroke-width: 22;
}

// A selected cable, or one being pulled, passes in front of the nodes: it would cover their connectors.
:global(.vue-flow__connection) .target,
.target--off {
    pointer-events: none;
}
</style>
