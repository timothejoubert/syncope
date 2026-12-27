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
    const tempo = reactive({ bpm: clock.bpm, isDetected: false, isPlaced: false, hasFailed: false })
    const update = (isDetected: boolean) => Object.assign(tempo, { bpm: Math.round(clock.bpm), isDetected, isPlaced: clock.isPlaced })

    // Listening for the beat is costly: only while a source needs it.
    const heard = computed(() => session.value.sources.some(({ type }) => type === 'rhythm') ? capture.value : undefined)

    watch(heard, async (active, _, onCleanup) => {
        update(false)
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
                if (!grid || !isActive) return
                const { barInPhrase, beatInBar, lastBeatMs, periodMs } = grid
                clock.follow((barInPhrase - 1) * 4 + beatInBar - 1 + (time - lastBeatMs) / periodMs, 60000 / periodMs)
                update(!clock.isPlaced || clock.isMatched)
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
        clock.tap(performance.now())
        update(false)
    }

    function release() {
        clock.release()
        update(false)
    }

    return { clock, tempo, tap, release }
})
