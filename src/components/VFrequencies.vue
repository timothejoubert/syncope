<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { useCanvas } from '~/composables/use-canvas'
import { useFrequencies } from '~/composables/use-frequencies'
import { useMicrophone } from '~/composables/use-microphone'
import { usePlayback } from '~/composables/use-playback'
import { DEFAULT_FREQUENCIES, GROUPS, SIGNALS, SPLITS } from '~/constants/signals'
import { bandsOf, hertzAt, moveSplit, positionOf } from '~/utils/split-spectrum'

const COLORS = { bass: '#f2f2f2', mid: '#a8a8a8', treble: '#6e6e6e' }
const LIMITS = ['Limite basses / médiums', 'Limite médiums / aigus']
const BARS = 64

const { frame } = usePlayback()
const { capture } = useMicrophone()
const frequencies = useFrequencies()

const { redraw } = useCanvas(useTemplateRef('spectrum'), (canvas, pixelRatio) => {
    const context = canvas.getContext('2d')
    const width = canvas.width / pixelRatio
    const height = canvas.height / pixelRatio
    context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    context?.clearRect(0, 0, width, height)
    const { spectrum } = frame.value
    if (!context || !spectrum) return
    const { bins, hertzPerBin } = spectrum
    const bands = bandsOf(frequencies.value)
    for (let i = 0; i < BARS; i++) {
        const from = Math.max(1, Math.floor(hertzAt(i / BARS) / hertzPerBin))
        const to = Math.max(from + 1, Math.ceil(hertzAt((i + 1) / BARS) / hertzPerBin))
        const bar = Math.max(1, Math.max(...bins.subarray(from, to)) / 255 * height)
        const group = GROUPS.find(key => hertzAt((i + 0.5) / BARS) < bands[key][1]) ?? 'treble'
        context.fillStyle = COLORS[group]
        context.fillRect(i * width / BARS, height - bar, width / BARS - 1, bar)
    }
})

watch([frame, frequencies], redraw, { deep: 1 })

const format = (hertz: number) => hertz.toLocaleString('fr')

const reset = () => frequencies.value = structuredClone(DEFAULT_FREQUENCIES)

function set(index: number, hertz: number) {
    if (hertz) frequencies.value.splits = moveSplit(frequencies.value.splits, index, hertz)
}

// The value may not have changed, in which case Vue would leave the control where it was.
function slide(index: number, { target }: Event) {
    const input = target as HTMLInputElement
    set(index, hertzAt(input.valueAsNumber))
    input.valueAsNumber = positionOf(frequencies.value.splits[index] ?? SPLITS.min)
}

function type(index: number, { target }: Event) {
    const input = target as HTMLInputElement
    set(index, input.valueAsNumber)
    input.valueAsNumber = frequencies.value.splits[index] ?? SPLITS.min
}
</script>

<template>
    <section
        aria-label="Fréquences"
        :class="$style.root"
    >
        <div :class="$style.chart">
            <canvas
                ref="spectrum"
                :class="$style.canvas"
                aria-hidden="true"
            />
            <p
                v-if="!capture"
                :class="$style.empty"
            >
                Active le micro pour voir le spectre.
            </p>
            <input
                v-for="(hertz, i) in frequencies.splits"
                :key="i"
                type="range"
                :class="$style.split"
                :aria-label="LIMITS[i]"
                :aria-valuetext="`${format(hertz)} hertz`"
                min="0"
                max="1"
                step="0.005"
                :value="positionOf(hertz)"
                @input="slide(i, $event)"
            >
        </div>
        <ul :class="$style.groups">
            <li
                v-for="key in GROUPS"
                :key="key"
                :style="{ '--color': COLORS[key], '--level': frame.levels[key] }"
            >
                {{ SIGNALS[key].label }}
                <span :class="$style.band">{{ bandsOf(frequencies)[key].map(format).join(' – ') }} Hz</span>
                <span :class="$style.level" />
            </li>
        </ul>
        <div :class="$style.fields">
            <!-- Memoised: the panel renders on every frame, which would erase what is being typed. -->
            <label
                v-for="(hertz, i) in frequencies.splits"
                :key="i"
                v-memo="[hertz]"
            >
                {{ LIMITS[i] }} (Hz)
                <input
                    type="number"
                    :min="SPLITS.min"
                    :max="SPLITS.max"
                    step="1"
                    :value="hertz"
                    @change="type(i, $event)"
                >
            </label>
            <label title="Une attaque est le moment où un son démarre">
                Attaques détectées dans
                <select v-model="frequencies.onset">
                    <option value="volume">Tout le spectre</option>
                    <option
                        v-for="key in GROUPS"
                        :key="key"
                        :value="key"
                    >
                        {{ SIGNALS[key].label }}
                    </option>
                </select>
            </label>
            <button
                type="button"
                @click="reset"
            >
                Rétablir
            </button>
        </div>
    </section>
</template>

<style lang="scss" module>
$thumb-width: 0.75rem;

@mixin thumb {
    width: $thumb-width;
    height: 7rem;
    border: 0;
    border-radius: 0;

    // A thin line, with a wider area to catch it.
    background: linear-gradient($color-text, $color-text) center / 3px 100% no-repeat, linear-gradient($color-ground, $color-ground) center / 7px 100% no-repeat;
    cursor: ew-resize;
    pointer-events: auto;
}

.root {
    display: grid;
    width: min(34rem, 100% - 2rem);
    padding: 1rem;
    border: 1px solid $color-line;
    background: $color-ground;
    font-size: 0.875rem;
    gap: 1rem;
}

.chart {
    position: relative;
    height: 7rem;
    border-bottom: 1px solid $color-line;
}

.canvas {
    width: 100%;
    height: 100%;
}

.empty {
    position: absolute;
    display: grid;
    color: $color-muted;
    inset: 0;
    place-items: center;
}

.chart > .split {
    position: absolute;
    width: auto;
    height: 100%;
    appearance: none;
    background: none;
    inline-size: calc(100% + #{$thumb-width});

    // Half a thumb wider on each side, so the line falls on its frequency.
    inset: 0 (-$thumb-width * 0.5);

    // Only the thumbs catch the pointer, so the input on top does not cover the other one.
    pointer-events: none;

    &::-webkit-slider-thumb {
        @include thumb;

        appearance: none;
    }

    &::-moz-range-thumb {
        @include thumb;
    }

    // Around the thumb: around the input, it would not tell which split has the focus.
    &:focus-visible {
        outline: none;

        &::-webkit-slider-thumb {
            outline: 3px solid $color-text;
        }

        &::-moz-range-thumb {
            outline: 3px solid $color-text;
        }
    }
}

.groups {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(3, 1fr);

    > li {
        padding-top: 0.4rem;
        border-top: 3px solid var(--color);
    }
}

.band {
    display: block;
    color: $color-muted;
    font-variant-numeric: tabular-nums;
}

.level {
    display: block;
    height: 0.5rem;
    margin-top: 0.4rem;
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

.fields {
    display: grid;
    align-items: end;
    gap: 0.75rem 1rem;
    grid-template-columns: 1fr 1fr;

    > label {
        display: grid;
        gap: 0.25rem;
    }
}
</style>
