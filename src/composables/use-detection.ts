import { computed, reactive, ref, watch } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { useMicrophone } from '~/composables/use-microphone'
import { useSession } from '~/composables/use-session'
import { matchDrops } from '~/utils/match-drops'
import type { SongSection } from '~/vendor/beatsense'
import workletUrl from '~/vendor/beatsense/worklet.js?url'

interface LogEntry {
    /** Seconds since the microphone started. */
    at: number
    type: 'section' | 'tempo' | 'drop' | 'mark'
    detail?: string
}

const idle = () => ({
    bpm: null as number | null,
    /** Reading of the second library, shown to judge the first. */
    otherBpm: null as number | null,
    beatInBar: 0,
    barInPhrase: 0,
    section: 'quiet' as SongSection,
    /** From 0 to 1, zero outside a build-up. */
    buildup: 0,
})

/** Finds tempo, bars, sections and drops while the microphone is on. */
export const useDetection = createGlobalState(() => {
    const { capture } = useMicrophone()
    const { shuffle } = useSession()

    const detection = reactive(idle())
    const log = ref<LogEntry[]>([])
    const error = ref('')
    const changesImageOnDrop = ref(false)
    let now = 0

    const record = (type: LogEntry['type'], detail?: string) => log.value.push({ at: Math.round(now / 100) / 10, type, detail })
    const timesOf = (type: LogEntry['type']) => log.value.filter(entry => entry.type === type).map(({ at }) => at)
    const score = computed(() => matchDrops(timesOf('mark'), timesOf('drop')))

    watch(() => detection.section, section => record('section', section))
    watch(() => detection.bpm, bpm => record('tempo', `${bpm} / ${detection.otherBpm}`))

    watch(capture, async (active, _, onCleanup) => {
        if (!active) return
        const { context, source, stream } = active
        const stops: (() => void)[] = []
        let isActive = true
        onCleanup(() => {
            isActive = false
            stops.forEach(stop => stop())
        })
        Object.assign(detection, idle())
        log.value = []
        error.value = ''
        now = 0

        try {
            const [{ AnalysisHost, AudioSource }, { createRealtimeBpmAnalyzer }] = await Promise.all([
                import('~/vendor/beatsense'),
                import('realtime-bpm-analyzer'),
            ])
            const worklet = new AudioSource({ context, workletUrl })
            const [, tempo] = await Promise.all([
                worklet.start(),
                createRealtimeBpmAnalyzer(context, { liveInput: stream.getAudioTracks()[0] }),
            ])
            stops.push(() => worklet.stop(), () => tempo.stop())
            if (!isActive) return stops.forEach(stop => stop())

            const host = new AnalysisHost()
            const { beatGrid, sectionTracker } = host.analysers
            let drops = 0
            worklet.onFrame((frame) => {
                const { t, bpm } = host.push(frame)
                const grid = beatGrid.getState()
                const { section, buildupProgress, dropCount } = sectionTracker.getState()
                now = t
                Object.assign(detection, {
                    bpm: bpm && Math.round(bpm),
                    beatInBar: grid?.beatInBar ?? 0,
                    barInPhrase: grid?.barInPhrase ?? 0,
                    section,
                    buildup: Math.round(buildupProgress * 10) / 10,
                })
                if (dropCount > drops) {
                    record('drop')
                    if (changesImageOnDrop.value) shuffle()
                }
                // Back to zero when a new song starts.
                drops = dropCount
            })
            tempo.on('reading', ({ bpm }) => {
                detection.otherBpm = Math.round(bpm)
            })
            source.connect(worklet.input)
            source.connect(tempo.input)
        }
        catch (cause) {
            if (!isActive) return
            console.error(cause)
            error.value = 'Détection indisponible. Le mappage du son continue de fonctionner.'
        }
    }, { immediate: true })

    return { detection, log, score, error, changesImageOnDrop, mark: () => record('mark') }
})
