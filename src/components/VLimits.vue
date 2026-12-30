<script setup lang="ts">
import type { Limits } from '~/constants/motions'
import { formatValue } from '~/utils/format-value'

defineProps<{
    label: string
    /** Names of the low and high thumbs. */
    captions: [string, string]
    min: number
    max: number
    step: number
    /** Where the value stands now. Left out while these limits do not apply. */
    live?: number
    /** Where something happens on the way. */
    mark?: number
}>()

const limits = defineModel<Limits>({ required: true })

/** The two thumbs stop at each other. */
function set(isHigh: boolean, { target }: Event) {
    const input = target as HTMLInputElement
    const [low, high] = limits.value
    limits.value = isHigh ? [low, Math.max(input.valueAsNumber, low)] : [Math.min(input.valueAsNumber, high), high]
    // The value may not have changed, in which case Vue would leave the thumb where it was dragged.
    input.valueAsNumber = limits.value[isHigh ? 1 : 0]
}
</script>

<template>
    <div
        :class="$style.root"
        :style="{ '--low': (limits[0] - min) / (max - min), '--high': (limits[1] - min) / (max - min) }"
    >
        <!-- Two native inputs on one track: HTML has no range control with two thumbs. -->
        <div :class="$style.track">
            <input
                v-for="(value, i) in limits"
                :key="i"
                type="range"
                :class="[$style.input, i === 0 && value > (min + max) / 2 && $style['input--above']]"
                :aria-label="`${label}, ${captions[i]?.toLowerCase()}`"
                :min="min"
                :max="max"
                :step="step"
                :value="value"
                @input="set(i === 1, $event)"
            >
            <span
                v-if="mark !== undefined"
                :class="$style.mark"
                :style="{ '--mark': (mark - min) / (max - min) }"
            />
            <span
                v-if="live !== undefined"
                :class="$style.live"
                :style="{ '--live': (live - min) / (max - min) }"
            />
        </div>
        <p
            :class="$style.values"
            aria-hidden="true"
        >
            <span
                v-for="(value, i) in limits"
                :key="i"
            >{{ formatValue(value, step) }}</span>
        </p>
    </div>
</template>

<style lang="scss" module>
$thumb-width: 0.75rem;

@mixin thumb {
    width: $thumb-width;
    height: 1.5rem;
    border: 2px solid $color-ground;
    border-radius: 0;
    background: $color-text;
    cursor: ew-resize;
    pointer-events: auto;
}

.values {
    display: flex;
    justify-content: space-between;
    margin-top: -0.6rem;
    color: $color-muted;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
}

.track {
    position: relative;
    height: $control-height;

    &::before,
    &::after {
        position: absolute;
        top: calc(50% - 1px);
        height: 2px;
        background: $color-line;
        content: '';
        inset-inline: 0;
    }

    &::after {
        top: calc(50% - 3px);
        height: 6px;
        background: $color-text;
        inset-inline: calc(var(--low) * (100% - #{$thumb-width}) + #{$thumb-width * 0.5}) calc((1 - var(--high)) * (100% - #{$thumb-width}) + #{$thumb-width * 0.5});
    }
}

.input {
    position: absolute;
    z-index: 1;
    appearance: none;
    background: none;
    inset: 0;

    // Only the thumbs catch the pointer, so the input on top does not cover the other one.
    pointer-events: none;

    &::-webkit-slider-thumb {
        @include thumb;

        appearance: none;
    }

    &::-moz-range-thumb {
        @include thumb;

        box-sizing: border-box;
    }
}

.mark {
    position: absolute;
    z-index: 2;
    top: calc(50% - 0.75rem);
    left: calc(var(--mark) * (100% - #{$thumb-width}) + #{$thumb-width * 0.5} - 1px);
    width: 2px;
    height: 1.5rem;
    background: $color-text;
    box-shadow: 0 0 0 2px $color-ground;
    pointer-events: none;
}

.live {
    position: absolute;
    z-index: 3;
    top: calc(50% - 0.5rem);
    left: calc(var(--live) * (100% - #{$thumb-width}) + #{$thumb-width * 0.5} - 0.5rem);
    width: 1rem;
    height: 1rem;
    border: 3px solid $color-ground;
    border-radius: 50%;
    background: $color-text;
    pointer-events: none;
}

// With both thumbs at the far right, the low one must stay reachable.
.input--above {
    z-index: 2;
}
</style>
