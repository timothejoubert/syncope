import { ref, shallowRef, watch } from 'vue'
import { createGlobalState, usePreferredReducedMotion, useRafFn } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import type { Input } from '~/constants/graph'
import type { Settings } from '~/constants/settings'
import { SIGNAL_KEYS, silence, type SignalLevels } from '~/constants/signals'
import { HISTORY_LENGTH, type Frame } from '~/engine/create-renderer'
import { follow, modulate, readSources, type Outputs, type Phases } from '~/utils/modulate'
import { createChoiceTracker } from '~/utils/track-choices'
import { follow as smooth } from '~/utils/track-signals'
import { createWave } from '~/utils/travel-wave'

export interface LiveFrame extends Frame {
    settings: Settings
    outputs: Outputs
    /** Signals before the thresholds of each source. */
    levels: SignalLevels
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
    const travel = createWave(HISTORY_LENGTH)
    const rawHistory = new Float32Array(HISTORY_LENGTH)
    const levels = silence()
    const phases: Phases = {}
    const choices = createChoiceTracker()
    let time = 0
    let soundMix = 0
    let pendingSteps = 0

    const sourcesOf = (input: Input | null) => session.value.sources.filter(({ id }) => input?.parts.some(({ source }) => source === id))
    /** The wave fades out with the microphone, unless a timed source also drives it. */
    const presenceOf = (input: Input) => sourcesOf(input).every(({ type }) => type === 'sound') ? soundMix : 1

    function compose(sound?: ReturnType<typeof listen>): LiveFrame {
        const { settings, sources, inputs } = session.value
        const outputs = readSources(sources, levels, phases, settings.seed)
        const { wave } = inputs
        return {
            settings: { ...modulate(session.value, outputs), ...choices.read(session.value) },
            outputs,
            levels: { ...levels },
            time,
            wave: wave ? presenceOf(wave) * wave.limits[1] : 0,
            pulse: wave ? presenceOf(wave) * follow(wave, outputs) : 0,
            history: travel.history,
            offset: travel.offset,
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

        const { settings, sources, inputs: { wave }, reactivity } = session.value
        const waveSound = sourcesOf(wave).find(source => source.type === 'sound')
        for (const source of sources) {
            // Counted in trips, so that changing the duration does not make the value jump.
            if (source.type !== 'sound') phases[source.id] = (phases[source.id] ?? 0) + seconds / source.seconds
        }
        // Fixed 60 Hz steps keep the smoothing and the wave identical on every display.
        for (pendingSteps += seconds * 60; pendingSteps >= 1; pendingSteps--) {
            for (const key of SIGNAL_KEYS) levels[key] = smooth(levels[key], sound?.levels[key] ?? 0, reactivity)
            rawHistory.copyWithin(1, 0, HISTORY_LENGTH - 1)
            // As a share of the high limit, which is how much the wave replaces the resting field.
            const outputs = readSources(sources, levels, phases, settings.seed)
            travel.advance(wave?.limits[1] ? follow(wave, outputs) / wave.limits[1] : 0, frame.value.settings.speed)
            rawHistory[0] = waveSound && sound ? sound.raw[waveSound.signal] : 0
        }

        choices.advance(session.value, readSources(sources, levels, phases, settings.seed), phases, seconds)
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
