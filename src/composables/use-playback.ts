import { ref, shallowRef, watch } from 'vue'
import { createGlobalState, usePreferredReducedMotion, useRafFn } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import { atRest } from '~/constants/motions'
import { RANGE_KEYS, type Settings } from '~/constants/settings'
import { SIGNAL_KEYS, silence } from '~/constants/signals'
import { HISTORY_LENGTH, type Frame } from '~/engine/create-renderer'
import { follow, modulate } from '~/utils/modulate'
import { follow as smooth } from '~/utils/track-signals'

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
    const phases = atRest()
    let time = 0
    let soundMix = 0
    let pendingSteps = 0

    function compose(sound?: ReturnType<typeof listen>): LiveFrame {
        const { settings, motions } = session.value
        const wave = motions.wave ? soundMix * motions.wave.limits[1] : 0
        return {
            settings: modulate(settings, motions, levels, phases),
            time,
            wave,
            pulse: motions.wave ? soundMix * follow(motions.wave, levels) : 0,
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

        const { motions, reactivity } = session.value
        const { wave } = motions
        for (const key of RANGE_KEYS) {
            const motion = motions[key]
            // Counted in trips, so that changing the duration does not make the value jump.
            if (motion && motion.mode !== 'sound') phases[key] += seconds / motion.seconds
        }
        // Fixed 60 Hz steps keep the travel speed identical on every display.
        for (pendingSteps += seconds * 60; pendingSteps >= 1; pendingSteps--) {
            for (const key of SIGNAL_KEYS) levels[key] = smooth(levels[key], sound?.levels[key] ?? 0, reactivity)
            history.copyWithin(1, 0, HISTORY_LENGTH - 1)
            rawHistory.copyWithin(1, 0, HISTORY_LENGTH - 1)
            // As a share of the high limit, which is how much the wave replaces the resting field.
            history[0] = wave?.limits[1] ? follow(wave, levels) / wave.limits[1] : 0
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
