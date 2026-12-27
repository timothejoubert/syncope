import { computed, reactive, watch } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import { createBeatClock } from '~/utils/beat-clock'
import { startBeatsense } from '~/utils/start-beatsense'

/** The beat, found in the music or tapped by hand. Keeps the last tempo known when both stop. */
export const useTempo = createGlobalState(() => {
    const { capture } = useMicrophone()
    const { session } = useSession()
    const clock = createBeatClock()
    const tempo = reactive({ bpm: clock.bpm, origin: 'none' as 'none' | 'detected' | 'tapped', hasFailed: false })

    // Listening for the beat is costly: only while a source needs it.
    const heard = computed(() => session.value.sources.some(({ type }) => type === 'rhythm') ? capture.value : undefined)

    watch(heard, async (active, _, onCleanup) => {
        if (tempo.origin === 'detected') tempo.origin = 'none'
        tempo.hasFailed = false
        if (!active) return
        let stop: (() => void) | undefined
        let isActive = true
        onCleanup(() => {
            isActive = false
            stop?.()
        })
        try {
            stop = await startBeatsense(active.context, active.source, ({ beatGrid }, time) => {
                const grid = beatGrid.getState()
                if (!grid || !isActive || tempo.origin === 'tapped') return
                const { barInPhrase, beatInBar, lastBeatMs, periodMs } = grid
                clock.follow((barInPhrase - 1) * 4 + beatInBar - 1 + (time - lastBeatMs) / periodMs, 60000 / periodMs)
                tempo.bpm = Math.round(clock.bpm)
                tempo.origin = 'detected'
            })
            if (!isActive) stop()
        }
        catch (cause) {
            if (!isActive) return
            console.error(cause)
            tempo.hasFailed = true
        }
    }, { immediate: true })

    function tap() {
        if (!clock.tap(performance.now())) return
        tempo.bpm = Math.round(clock.bpm)
        tempo.origin = 'tapped'
    }

    /** Back to the music. */
    function release() {
        tempo.origin = 'none'
    }

    return { clock, tempo, tap, release }
})
