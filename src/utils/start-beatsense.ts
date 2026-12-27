import type { AnalysisHost } from '~/vendor/beatsense'
import workletUrl from '~/vendor/beatsense/worklet.js?url'

/** Analyses a sound with beatsense, loaded on first use. `onFrame` gets the time in milliseconds. Resolves to what stops it. */
export async function startBeatsense(context: AudioContext, source: AudioNode, onFrame: (analysers: AnalysisHost['analysers'], time: number, bpm: number | null) => void) {
    const { AnalysisHost, AudioSource } = await import('~/vendor/beatsense')
    const worklet = new AudioSource({ context, workletUrl })
    await worklet.start()
    const host = new AnalysisHost()
    worklet.onFrame((frame) => {
        const { t, bpm } = host.push(frame)
        onFrame(host.analysers, t, bpm)
    })
    source.connect(worklet.input)
    return () => worklet.stop()
}
