<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { useFullscreen, useWakeLock } from '@vueuse/core'
import { useDetection } from '~/composables/use-detection'
import { useMicrophone } from '~/composables/use-microphone'
import { usePlayback } from '~/composables/use-playback'
import { useSession } from '~/composables/use-session'
import { useShortcuts } from '~/composables/use-shortcuts'
import { CHOICE_KEYS, RANGE_KEYS, RANGES } from '~/constants/settings'
import VChoiceSetting from '~/components/VChoiceSetting.vue'
import VDetection from '~/components/VDetection.vue'
import VMapping from '~/components/VMapping.vue'
import VMeters from '~/components/VMeters.vue'
import VPaletteSetting from '~/components/VPaletteSetting.vue'
import VPresets from '~/components/VPresets.vue'
import VRangeSetting from '~/components/VRangeSetting.vue'
import VReactions from '~/components/VReactions.vue'
import VStage from '~/components/VStage.vue'
import VTabs from '~/components/VTabs.vue'

const TABS = { image: 'Image', matter: 'Matière', sound: 'Son', reactions: 'Réactions' }
const rangesOf = (tab: 'image' | 'matter') => RANGE_KEYS.filter(key => RANGES[key].tab === tab)

const { undo, canUndo, shuffle, varyAll, varyingCount } = useSession()
const { isPlaying } = usePlayback()
const { capture, isStarting, error, start, stop } = useMicrophone()
const { mark } = useDetection()

const tab = ref<keyof typeof TABS>('image')

const { isSupported: canGoFullscreen, isFullscreen, toggle: toggleFullscreen } = useFullscreen(useTemplateRef('stage'))
const { request, release } = useWakeLock()
// The system may refuse, on low battery for instance: the screen then sleeps as usual.
watch(isFullscreen, active => active ? request('screen').catch(() => {}) : release())

useShortcuts({
    f: toggleFullscreen,
    d: () => {
        if (capture.value) mark()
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
        <div :class="$style.panel">
            <div :class="$style.head">
                <div :class="$style.top">
                    <h1 :class="$style.title">
                        Syncope
                    </h1>
                    <button
                        v-if="canGoFullscreen"
                        type="button"
                        aria-keyshortcuts="F"
                        @click="toggleFullscreen"
                    >
                        Plein écran (F)
                    </button>
                </div>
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
                        :aria-pressed="!!capture"
                        :disabled="isStarting"
                        @click="capture ? stop() : start()"
                    >
                        Micro
                    </button>
                </div>
                <div :class="$style.top">
                    <p :class="$style.note">
                        {{ varyingCount ? `Réglages que Hasard fait varier : ${varyingCount}` : 'Tout est fixe : Hasard change seulement le cadrage.' }}
                    </p>
                    <button
                        type="button"
                        @click="varyAll(!varyingCount)"
                    >
                        {{ varyingCount ? 'Tout fixer' : 'Tout varier' }}
                    </button>
                </div>
                <p
                    role="status"
                    :class="$style.note"
                >
                    {{ error }}
                </p>
                <VPresets />
            </div>
            <VTabs
                v-model="tab"
                label="Réglages"
                :tabs="TABS"
            >
                <template #image>
                    <VChoiceSetting
                        v-for="key in CHOICE_KEYS"
                        :key="key"
                        :name="key"
                    />
                    <VRangeSetting
                        v-for="key in rangesOf('image')"
                        :key="key"
                        :name="key"
                    />
                </template>
                <template #matter>
                    <VPaletteSetting />
                    <VRangeSetting
                        v-for="key in rangesOf('matter')"
                        :key="key"
                        :name="key"
                    />
                </template>
                <template #sound>
                    <VMapping />
                    <template v-if="capture">
                        <VMeters />
                        <VDetection />
                    </template>
                    <p
                        v-else
                        :class="$style.note"
                    >
                        Active le micro pour voir ce qu'il capte. Le son reste dans cette page.
                    </p>
                </template>
                <template #reactions>
                    <VReactions />
                </template>
            </VTabs>
        </div>
    </main>
</template>

<style lang="scss" module>
.root {
    @include from-desktop {
        display: grid;
        height: 100dvh;
        grid-template-columns: 1fr 27rem;
    }
}

// On a phone the image stays in view while the settings scroll under it.
.stage {
    position: sticky;
    z-index: 3;
    top: 0;
    height: 45dvh;

    @include from-desktop {
        position: static;
        height: 100%;
    }

    &:fullscreen {
        height: 100%;
        cursor: none;
    }
}

.panel {
    @include from-desktop {
        overflow-y: auto;
    }

    // Actions and presets stay in view when there is room left for the settings.
    @media (width >= 60rem) and (height >= 45rem) {
        display: grid;
        grid-template-rows: auto auto 1fr;
        overflow-y: hidden;

        > [role='tabpanel'] {
            overflow-y: auto;
        }
    }
}

.head {
    display: grid;
    padding: 1.25rem;
    gap: 0.9rem;
}

.top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;

    > button {
        flex: none;
    }
}

.title {
    font-family: 'Anybody Variable', 'Arial Black', sans-serif;
    font-size: 1.5rem;
    font-stretch: 130%;
    font-weight: 700;
    line-height: 1;
}

.actions {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: repeat(4, 1fr);

    > button {
        padding-inline: 0.25rem;

        &[aria-pressed='true'] {
            background: $color-text;
            color: $color-ground;
        }
    }
}

.shuffle {
    background: $color-text;
    color: $color-ground;
    font-weight: 600;
}

.note {
    color: $color-muted;

    &:empty {
        display: none;
    }
}
</style>
