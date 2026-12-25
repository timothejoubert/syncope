<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { useCanvas } from '~/composables/use-canvas'
import { usePlayback } from '~/composables/use-playback'
import { SIGNALS } from '~/constants/signals'

const LIGHT = '#f2f2f2'
const MIDDLE = '#a8a8a8'
const DARK = '#6e6e6e'
const BANDS = [
    { band: SIGNALS.bass.band, color: LIGHT },
    { band: SIGNALS.mid.band, color: MIDDLE },
    { band: SIGNALS.treble.band, color: DARK },
]
const BARS = 48

const { frame } = usePlayback()

// Log scale from 30 Hz to 16 kHz, closer to how pitch is heard.
const hertzAt = (bar: number) => 30 * (16000 / 30) ** (bar / BARS)

function prepare(canvas: HTMLCanvasElement, pixelRatio: number) {
    const context = canvas.getContext('2d')
    const width = canvas.width / pixelRatio
    const height = canvas.height / pixelRatio
    context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    context?.clearRect(0, 0, width, height)
    return { context, width, height }
}

const spectrumMeter = useCanvas(useTemplateRef('spectrum'), (canvas, pixelRatio) => {
    const { context, width, height } = prepare(canvas, pixelRatio)
    const { bins, hertzPerBin } = frame.value
    if (!context || !bins) return
    for (let i = 0; i < BARS; i++) {
        const from = Math.max(1, Math.floor(hertzAt(i) / hertzPerBin))
        const to = Math.max(from + 1, Math.ceil(hertzAt(i + 1) / hertzPerBin))
        const bar = Math.max(1, Math.max(...bins.subarray(from, to)) / 255 * height)
        context.fillStyle = BANDS.find(({ band }) => hertzAt(i) < band[1])?.color ?? '#444'
        context.fillRect(i * width / BARS, height - bar, width / BARS - 2, bar)
    }
})

const timelineMeter = useCanvas(useTemplateRef('timeline'), (canvas, pixelRatio) => {
    const { context, width, height } = prepare(canvas, pixelRatio)
    if (!context) return
    const trace = (values: Float32Array) => {
        context.beginPath()
        values.forEach((value, i) => context.lineTo(i / (values.length - 1) * width, height - 1 - value * (height - 2)))
    }
    trace(frame.value.history)
    context.lineTo(width, height)
    context.lineTo(0, height)
    context.fillStyle = DARK
    context.fill()
    trace(frame.value.rawHistory)
    // Dark casing keeps the line readable over the filled curve.
    context.strokeStyle = '#111'
    context.lineWidth = 5
    context.stroke()
    context.strokeStyle = LIGHT
    context.lineWidth = 2
    context.stroke()
})

watch(frame, () => {
    spectrumMeter.redraw()
    timelineMeter.redraw()
})
</script>

<template>
    <div :class="$style.root">
        <figure>
            <figcaption>Ce que capte le micro</figcaption>
            <canvas
                ref="spectrum"
                :class="$style.canvas"
                aria-hidden="true"
            />
            <p :class="$style.bands">
                <span :class="$style.key">Basses</span>
                <span :class="[$style.key, $style['key--mid']]">Médiums</span>
                <span :class="[$style.key, $style['key--treble']]">Aigus</span>
            </p>
        </figure>
        <figure>
            <figcaption :class="$style.legend">
                Ce que reçoit l'onde
                <span :class="[$style.key, $style['key--treble']]">Envoyé</span>
                <span :class="$style.key">Capté, brut</span>
            </figcaption>
            <canvas
                ref="timeline"
                :class="$style.canvas"
                aria-hidden="true"
            />
            <p :class="$style.scale">
                <span>Maintenant (centre)</span>
                <span>Il y a 2 s (bords)</span>
            </p>
        </figure>
    </div>
</template>

<style lang="scss" module>
.root {
    display: grid;
    font-size: 0.875rem;
    gap: 1.25rem;
}

.canvas {
    height: 5.5rem;
    border-bottom: 1px solid;
    margin-block: 0.4rem 0.3rem;
}

// Same log scale as the spectrum: 300 Hz and 3 kHz fall at 37 % and 73 %.
.bands {
    display: grid;
    grid-template-columns: 36.7fr 36.7fr 26.6fr;
}

.legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.9rem;
}

.scale {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
}

.key {
    white-space: nowrap;

    &::before {
        display: inline-block;
        width: 0.8em;
        height: 0.8em;
        margin-right: 0.35em;
        background: #f2f2f2;
        content: '';
    }
}

.key--mid::before {
    background: #a8a8a8;
}

.key--treble::before {
    background: #6e6e6e;
}
</style>
