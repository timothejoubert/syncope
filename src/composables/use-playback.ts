import { ref, shallowRef, watch } from 'vue'
import { createGlobalState, usePreferredReducedMotion, useRafFn } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import type { Settings } from '~/constants/settings'
import { SIGNAL_KEYS, silence } from '~/constants/signals'
import { HISTORY_LENGTH, type Frame } from '~/engine/create-renderer'
import { follows, modulate } from '~/utils/modulate'
import { follow } from '~/utils/track-signals'

export interface LiveFrame extends Frame {
    settings: Settings
    /** Level sent to the wave, from 0 to 1. */
    pulse: number
    /** Wave signal before treatment, newest first. */
    rawHistory: Float32Array
    bins?: Uint8Array
    hertzPerBin: number
}

/** The clock: advances time, listens, and publishes one frame that the stage and meters draw. */
export const usePlayback = createGlobalState(() => {
    const { session } = useSession()
    const { capture, listen } = useMicrophone()

    const isPlaying = ref(usePreferredReducedMotion().value !== 'reduce')
    const history = new Float32Array(HISTORY_LENGTH)
    const rawHistory = new Float32Array(HISTORY_LENGTH)
    const levels = silence()
    let time = 0
    let soundMix = 0
    let pendingSteps = 0

    function compose(sound?: ReturnType<typeof listen>): LiveFrame {
        const { settings, routes } = session.value
        const wave = routes.wave ? soundMix * routes.wave.limits[1] : 0
        return {
            settings: modulate(settings, routes, levels),
            time,
            wave,
            pulse: routes.wave ? soundMix * follows(routes.wave, levels) : 0,
            history,
            rawHistory,
            bins: sound?.bins,
            hertzPerBin: sound?.hertzPerBin ?? 0,
        }
    }

    const frame = shallowRef(compose())

    function step(seconds: number) {
        const sound = listen()
        soundMix += ((sound ? 1 : 0) - soundMix) * Math.min(seconds * 3, 1)
        if (!sound && soundMix < 0.01) soundMix = 0

        const { routes, reactivity } = session.value
        const { wave } = routes
        // Fixed 60 Hz steps keep the travel speed identical on every display.
        for (pendingSteps += seconds * 60; pendingSteps >= 1; pendingSteps--) {
            for (const key of SIGNAL_KEYS) levels[key] = follow(levels[key], sound?.levels[key] ?? 0, reactivity)
            history.copyWithin(1, 0, HISTORY_LENGTH - 1)
            rawHistory.copyWithin(1, 0, HISTORY_LENGTH - 1)
            // As a share of the high limit, which is how much the wave replaces the resting field.
            history[0] = wave?.limits[1] ? follows(wave, levels) / wave.limits[1] : 0
            rawHistory[0] = wave && sound ? sound.raw[wave.signal] : 0
        }

        const next = compose(sound)
        time += seconds * next.settings.speed
        frame.value = next
    }

    const { pause, resume } = useRafFn(({ delta }) => step(Math.min(delta, 100) / 1000), { immediate: false })
    watch(isPlaying, playing => playing ? resume() : pause(), { immediate: true })
    watch(capture, (active) => {
        if (active) isPlaying.value = true
    })
    // Frozen, the image still follows the controls.
    watch(session, () => {
        if (isPlaying.value) return
        const { bins, hertzPerBin } = frame.value
        frame.value = { ...compose(), bins, hertzPerBin }
    }, { deep: true })

    return { frame, isPlaying }
})
