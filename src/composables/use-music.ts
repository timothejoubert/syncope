import { computed, reactive, watch } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import { DRUM_KEYS, DRUMS, type DrumKey } from '~/constants/signals'
import { createBeatClock } from '~/utils/beat-clock'
import { startBeatsense } from '~/utils/start-beatsense'

/** What is recognised in the music: its beat, which can also be tapped by hand, and its drum hits. Keeps the last tempo known when both stop. */
export const useMusic = createGlobalState(() => {
    const { capture } = useMicrophone()
    const { session } = useSession()
    const clock = createBeatClock()
    const tempo = reactive({ bpm: clock.bpm, isDetected: false, isPlaced: false, hasFailed: false })
    const update = (isDetected: boolean) => Object.assign(tempo, { bpm: Math.round(clock.bpm), isDetected, isPlaced: clock.isPlaced })

    const hits = new Set<DrumKey>()

    // Costly: only while a source needs it, and once for all of them.
    const isNeeded = computed(() => session.value.sources.some(source => source.type === 'rhythm' || (source.type === 'sound' && Object.hasOwn(DRUMS, source.signal))))
    const heard = computed(() => isNeeded.value ? capture.value : undefined)

    watch(heard, async (active, _, onCleanup) => {
        update(false)
        tempo.hasFailed = false
        hits.clear()
        if (!active) return
        let stop: (() => void) | undefined
        let isActive = true
        onCleanup(() => {
            isActive = false
            stop?.()
        })
        try {
            let last: Partial<Record<DrumKey, number | null>> = {}
            stop = await startBeatsense(active.context, active.source, ({ beatGrid, drumHits }, time) => {
                if (!isActive) return
                const latest = drumHits.getLastHits()
                for (const key of DRUM_KEYS) if (latest[key] !== (last[key] ?? null)) hits.add(key)
                last = latest
                const grid = beatGrid.getState()
                if (!grid) return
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

    /** Drums hit since the last call. */
    function takeHits() {
        const taken = new Set(hits)
        hits.clear()
        return taken
    }

    return { clock, tempo, tap, release, takeHits }
})
