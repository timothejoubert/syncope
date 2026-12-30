import { computed, ref, shallowRef, watch } from 'vue'
import { createGlobalState, usePreferredReducedMotion, useRafFn } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useMusic } from '~/composables/use-music'
import { useSession } from '~/composables/use-session'
import { isDeformation, isWave, type Input, type MotionKey } from '~/constants/graph'
import type { Settings, WaveId } from '~/constants/settings'
import { DRUM_KEYS, LEVEL_KEYS, silence, type SignalLevels } from '~/constants/signals'
import { HISTORY_LENGTH, type Frame, type WaveFrame } from '~/engine/create-renderer'
import { follow, modulate, readSources, type Heard, type Outputs, type Phases } from '~/utils/modulate'
import { createChoiceTracker } from '~/utils/track-choices'
import { createConditionTracker, type Verdict } from '~/utils/track-conditions'
import { ease, follow as smooth, type Spectrum } from '~/utils/track-signals'
import { createWave } from '~/utils/travel-wave'
import { withoutDisabled } from '~/utils/without-disabled'

export interface LiveFrame extends Frame {
    settings: Settings
    outputs: Outputs
    levels: SignalLevels
    /** What each sound source hears, before its thresholds. */
    heard: Heard
    /** Level sent to each wave, from 0 to 1. */
    pulses: Record<WaveId, number>
    /** Of each input that has conditions. */
    verdicts: Partial<Record<MotionKey, Verdict>>
    spectrum?: Spectrum
}

/** The clock: advances time, listens, and publishes one frame that the stage and meters draw. */
export const usePlayback = createGlobalState(() => {
    const { session } = useSession()
    const { capture, listen } = useMicrophone()
    const { clock, takeHits } = useMusic()
    const active = computed(() => withoutDisabled(session.value))

    const isPlaying = ref(usePreferredReducedMotion().value !== 'reduce')
    const travels: Record<WaveId, ReturnType<typeof createWave>> = {}
    const travelOf = (id: WaveId) => travels[id] ??= createWave(HISTORY_LENGTH)
    const levels = silence()
    const heard: Heard = {}
    const phases: Phases = {}
    const choices = createChoiceTracker()
    const conditions = createConditionTracker()
    let time = 0
    let soundMix = 0
    let pendingSteps = 0

    const sourcesOf = (input: Input | null) => active.value.sources.filter(({ id }) => input?.parts.some(({ source }) => source === id))
    /** A wave fades out with the microphone, unless a timed source also drives it. */
    const presenceOf = (input: Input) => sourcesOf(input).every(({ type }) => type === 'sound') ? soundMix : 1

    /** By default, without fading. */
    function compose(sound?: ReturnType<typeof listen>, seconds = Infinity): LiveFrame {
        const { settings, sources, effects, waves } = active.value
        const outputs = readSources(sources, heard, phases, settings.seed)
        const options = choices.read(active.value)
        conditions.advance(active.value, outputs, Object.assign({ ...settings }, options), seconds)
        const inputs = conditions.apply(active.value.inputs)
        const pulses: LiveFrame['pulses'] = {}
        const frames: Record<WaveId, WaveFrame> = {}
        for (const id of effects.filter(isWave)) {
            const level = inputs[`${id}.level`]
            if (!level) continue
            const { history, offset } = travelOf(id)
            frames[id] = { mix: presenceOf(level) * level.limits[1], history, offset }
            pulses[id] = presenceOf(level) * follow(level, outputs)
        }
        const received = effects.filter(isDeformation).map((id) => {
            const wave = waves[id]
            return [id, wave && frames[wave]]
        })
        return {
            settings: Object.assign(modulate({ settings, inputs }, outputs), options),
            outputs,
            levels: { ...levels },
            heard: { ...heard },
            time,
            waves: Object.fromEntries(received),
            pulses,
            verdicts: conditions.read(),
            spectrum: sound?.spectrum,
        }
    }

    const frame = shallowRef(compose())

    function step(seconds: number) {
        const sound = listen()
        soundMix += ((sound ? 1 : 0) - soundMix) * Math.min(seconds * 3, 1)
        if (!sound && soundMix < 0.01) soundMix = 0

        const { settings, sources, effects, reactivity } = active.value
        const inputs = conditions.apply(active.value.inputs)
        const waves = effects.filter(isWave)
        clock.advance(seconds)
        for (const source of sources) {
            if (source.type === 'rhythm') phases[source.id] = clock.position / source.beats
            // Counted in trips, so that changing the duration does not make the value jump.
            else if (source.type !== 'sound') phases[source.id] = (phases[source.id] ?? 0) + seconds / source.seconds
        }
        // Fixed 60 Hz steps keep the smoothing and the waves identical on every display.
        for (pendingSteps += seconds * 60; pendingSteps >= 1; pendingSteps--) {
            for (const key of LEVEL_KEYS) levels[key] = smooth(levels[key], sound?.levels[key] ?? 0, reactivity)
            // Full at once: smoothed on the way up, a hit would never reach the triggers.
            const hits = takeHits()
            for (const key of DRUM_KEYS) levels[key] = hits.has(key) ? 1 : smooth(levels[key], 0, reactivity)
            for (const source of sources) if (source.type === 'sound') heard[source.id] = ease(heard[source.id] ?? 0, levels[source.signal], source.smoothing)
            const outputs = readSources(sources, heard, phases, settings.seed)
            for (const id of waves) {
                const level = inputs[`${id}.level`]
                // As a share of the high limit, which is how much the wave replaces the resting zones.
                travelOf(id).advance(level?.limits[1] ? follow(level, outputs) / level.limits[1] : 0, frame.value.settings.speed)
            }
        }

        choices.advance(active.value, readSources(sources, heard, phases, settings.seed), phases, seconds)
        const next = compose(sound, seconds)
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
        const { spectrum } = frame.value
        frame.value = { ...compose(), spectrum }
    }, { deep: true })

    return { frame, isPlaying }
})
