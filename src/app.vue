<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { useEventListener, useFullscreen, useWakeLock } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { usePlayback } from '~/composables/use-playback'
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'
import { useShortcuts } from '~/composables/use-shortcuts'
import { useMusic } from '~/composables/use-music'
import VFrequencies from '~/components/VFrequencies.vue'
import VGraph from '~/components/VGraph.vue'
import VPresets from '~/components/VPresets.vue'
import VSlider from '~/components/VSlider.vue'
import VStage from '~/components/VStage.vue'

const { session, undo, canUndo, shuffle } = useSession()
const { isPlaying } = usePlayback()
const { capture, isStarting, error, start, stop } = useMicrophone()

const isGraphShown = ref(true)
const isTuning = ref(false)
const tuneButton = useTemplateRef('tuneButton')

function closeTuning() {
    isTuning.value = false
    tuneButton.value?.focus()
}

const { isSupported: canGoFullscreen, isFullscreen, toggle: toggleFullscreen } = useFullscreen(useTemplateRef('stage'))
const { request, release } = useWakeLock()
// The system may refuse, on low battery for instance: the screen then sleeps as usual.
watch(isFullscreen, active => active ? request('screen').catch(() => {}) : release())

const { loadNext } = usePresets()
// Only in full screen: elsewhere the arrows move sliders and nodes. Captured, as one of those may still have the focus.
useEventListener('keydown', (event) => {
    if (!isFullscreen.value || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) loadNext(event.key === 'ArrowRight' ? 1 : -1)
}, { capture: true })

const { tap } = useMusic()

useShortcuts({
    t: tap,
    f: toggleFullscreen,
    g: () => {
        isGraphShown.value = !isGraphShown.value
    },
})
</script>

<template>
    <main :class="$style.root">
        <div
            ref="stage"
            :class="$style.stage"
        >
            <VStage />
        </div>
        <div :class="$style.bar">
            <h1 :class="$style.title">
                Syncope
            </h1>
            <div
                role="group"
                aria-label="Image"
                :class="$style.group"
            >
                <button
                    type="button"
                    :class="$style.shuffle"
                    @click="shuffle"
                >
                    Hasard
                </button>
                <button
                    type="button"
                    :disabled="!canUndo"
                    @click="undo"
                >
                    Annuler
                </button>
                <button
                    type="button"
                    @click="isPlaying = !isPlaying"
                >
                    {{ isPlaying ? 'Figer' : 'Animer' }}
                </button>
            </div>
            <div
                role="group"
                aria-label="Son"
                :class="$style.group"
            >
                <button
                    type="button"
                    :aria-pressed="!!capture"
                    :disabled="isStarting"
                    @click="capture ? stop() : start()"
                >
                    Micro
                </button>
                <button
                    ref="tuneButton"
                    type="button"
                    aria-controls="frequencies"
                    :aria-expanded="isTuning"
                    @click="isTuning = !isTuning"
                >
                    Fréquences
                </button>
                <VSlider
                    v-model="session.reactivity"
                    label="Réactivité"
                    title="La rapidité avec laquelle les signaux suivent le son"
                    :class="$style.reactivity"
                    :min="0"
                    :max="1"
                    :step="0.05"
                />
                <p
                    role="status"
                    :class="$style.note"
                >
                    {{ error }}
                </p>
            </div>
            <div
                role="group"
                aria-label="Affichage"
                :class="$style.group"
            >
                <button
                    type="button"
                    aria-keyshortcuts="G"
                    @click="isGraphShown = !isGraphShown"
                >
                    {{ isGraphShown ? 'Masquer' : 'Afficher' }} l’interface (G)
                </button>
                <button
                    v-if="canGoFullscreen"
                    type="button"
                    aria-keyshortcuts="F"
                    title="En plein écran, les flèches gauche et droite changent de preset"
                    @click="toggleFullscreen"
                >
                    Plein écran (F)
                </button>
            </div>
        </div>
        <VPresets
            v-show="isGraphShown"
            :class="$style.presets"
        />
        <VGraph
            v-show="isGraphShown"
            :class="$style.graph"
        />
        <!-- After the graph, which it covers. -->
        <VFrequencies
            v-if="isTuning"
            id="frequencies"
            :class="$style.frequencies"
            @keydown.esc="closeTuning"
        />
    </main>
</template>

<style lang="scss" module>
.root {
    position: relative;
    display: grid;
    height: 100dvh;
    grid-template-rows: auto auto minmax(0, 1fr);
}

// The image fills the page, under everything else.
.stage {
    position: absolute;
    inset: 0;

    &:fullscreen {
        height: 100%;
        cursor: none;
    }
}

.bar,
.presets {
    position: relative;
    padding: 0.75rem 1.25rem;
    background: $color-ground;
}

.bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0;
}

.group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;

    + .group {
        padding-left: 1.25rem;
        border-left: 1px solid $color-line;
        margin-left: 1.25rem;
    }

    // Apart, on the right.
    &:last-child {
        padding-left: 0;
        border-left: 0;
        margin-left: auto;
    }

    > button:is([aria-pressed='true'], [aria-expanded='true']) {
        background: $color-text;
        color: $color-ground;
    }
}

.presets {
    padding-top: 0;
}

.title {
    margin-right: 1.25rem;
    font-family: 'Anybody Variable', 'Arial Black', sans-serif;
    font-size: 1.5rem;
    font-stretch: 130%;
    font-weight: 700;
    line-height: 1;
}

.group > .shuffle {
    background: $color-text;
    color: $color-ground;
    font-weight: 600;
}

.reactivity {
    width: 11rem;

    > input {
        height: 1.5rem;
    }
}

.graph {
    grid-area: 3 / 1;
}

.frequencies {
    position: relative;
    z-index: 1;
    margin: 1rem;
    grid-area: 3 / 1;
    place-self: start end;
}

.note {
    color: $color-muted;

    &:empty {
        display: none;
    }
}
</style>
