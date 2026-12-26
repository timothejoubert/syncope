<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { useFullscreen, useWakeLock } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { useShortcuts } from '~/composables/use-shortcuts'
import VGraph from '~/components/VGraph.vue'
import VPresets from '~/components/VPresets.vue'
import VSlider from '~/components/VSlider.vue'
import VStage from '~/components/VStage.vue'

const { session, undo, canUndo, shuffle } = useSession()
const { isPlaying } = usePlayback()
const { capture, isStarting, error, start, stop } = useMicrophone()

const isGraphShown = ref(true)

const { isSupported: canGoFullscreen, isFullscreen, toggle: toggleFullscreen } = useFullscreen(useTemplateRef('stage'))
const { request, release } = useWakeLock()
// The system may refuse, on low battery for instance: the screen then sleeps as usual.
watch(isFullscreen, active => active ? request('screen').catch(() => {}) : release())

useShortcuts({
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
                <VSlider
                    v-model="session.reactivity"
                    label="Réactivité"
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

    > button[aria-pressed='true'] {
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
    grid-row: 3;
}

.note {
    color: $color-muted;

    &:empty {
        display: none;
    }
}
</style>
