<script setup lang="ts">
import { ref, watch } from 'vue'
import { useMicrophone } from '~/composables/use-microphone'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { PRESETS } from '~/constants/presets'
import VDetection from '~/components/VDetection.vue'
import VMapping from '~/components/VMapping.vue'
import VMeters from '~/components/VMeters.vue'
import VPresetButton from '~/components/VPresetButton.vue'
import VSettings from '~/components/VSettings.vue'
import VStage from '~/components/VStage.vue'

const { load, undo, canUndo, shuffle } = useSession()
const { isPlaying } = usePlayback()
const { capture, isStarting, error, start, stop } = useMicrophone()

const isMappingOpen = ref(false)
watch(capture, (active) => {
    if (active) isMappingOpen.value = true
})
</script>

<template>
    <main :class="$style.root">
        <div :class="$style.stage">
            <VStage />
        </div>
        <div :class="$style.panel">
            <h1 :class="$style.title">
                Syncope
            </h1>
            <div :class="$style.actions">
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
                    Précédent
                </button>
                <button
                    type="button"
                    @click="isPlaying = !isPlaying"
                >
                    {{ isPlaying ? 'Figer' : 'Animer' }}
                </button>
                <button
                    type="button"
                    :disabled="isStarting"
                    @click="capture ? stop() : start()"
                >
                    {{ capture ? 'Couper le micro' : 'Écouter le micro' }}
                </button>
            </div>
            <p
                role="status"
                :class="$style.status"
            >
                {{ error || (capture ? 'Micro actif. Le son reste dans cette page.' : '') }}
            </p>
            <template v-if="capture">
                <VDetection />
                <VMeters />
            </template>
            <VSettings />
            <details
                :open="isMappingOpen"
                @toggle="isMappingOpen = ($event.target as HTMLDetailsElement).open"
            >
                <summary :class="$style.summary">
                    Relier le son au visuel
                </summary>
                <VMapping />
            </details>
            <section>
                <h2 :class="$style.subtitle">
                    Rendus retenus
                </h2>
                <ul :class="$style.presets">
                    <li
                        v-for="{ label, settings } in PRESETS"
                        :key="label"
                    >
                        <VPresetButton
                            :class="$style.preset"
                            :label="label"
                            :settings="settings"
                            @click="load(settings)"
                        />
                    </li>
                </ul>
            </section>
        </div>
    </main>
</template>

<style lang="scss" module>
.root {
    @include from-desktop {
        display: grid;
        height: 100dvh;
        grid-template-columns: 1fr 26rem;
    }
}

// On a phone the image stays in view while the settings scroll under it.
.stage {
    position: sticky;
    z-index: 1;
    top: 0;
    height: 45dvh;

    @include from-desktop {
        position: static;
        height: 100%;
    }
}

.panel {
    display: grid;
    align-content: start;
    padding: 1.25rem;
    gap: 1.25rem;

    @include from-desktop {
        overflow-y: auto;
    }
}

.title {
    font-size: 1.5rem;
}

.subtitle {
    margin-bottom: 0.9rem;
    font-size: 1.15rem;
}

.actions {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: 1fr 1fr;
}

.shuffle {
    background: $color-pink;
    color: $color-deep;
    font-weight: 600;
}

.status:empty {
    display: none;
}

.summary {
    min-height: $control-height;
    cursor: pointer;
    font-weight: 600;
    padding-block: 0.6rem;
}

.presets {
    display: grid;
    gap: 0.9rem;
    grid-template-columns: repeat(3, 1fr);
}

.preset {
    width: 100%;
    height: 100%;
}
</style>
