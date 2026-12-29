import { readonly, ref, shallowRef } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { useFrequencies } from '~/composables/use-frequencies'
import { bandsOf } from '~/utils/split-spectrum'
import { createSignalTracker } from '~/utils/track-signals'

interface Analysis {
    analyser: AnalyserNode
    bins: Uint8Array<ArrayBuffer>
    hertzPerBin: number
}

interface Capture {
    stream: MediaStream
    context: AudioContext
    source: MediaStreamAudioSourceNode
    fine: Analysis
    quick: Analysis
    track: ReturnType<typeof createSignalTracker>
}

function analyse(context: AudioContext, source: AudioNode, fftSize: number): Analysis {
    const analyser = new AnalyserNode(context, { fftSize, smoothingTimeConstant: 0.5 })
    source.connect(analyser)
    return { analyser, bins: new Uint8Array(analyser.frequencyBinCount), hertzPerBin: context.sampleRate / fftSize }
}

/** Sound is analysed in the page: nothing is recorded or sent. */
export const useMicrophone = createGlobalState(() => {
    const frequencies = useFrequencies()
    const capture = shallowRef<Capture>()
    const isStarting = ref(false)
    const error = ref('')

    function stop() {
        capture.value?.stream.getTracks().forEach(track => track.stop())
        capture.value?.context.close()
        capture.value = undefined
    }

    async function start() {
        if (isStarting.value || capture.value) return
        isStarting.value = true
        error.value = ''
        let stream: MediaStream | undefined
        try {
            // Voice processing would flatten music.
            const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
            stream = await navigator.mediaDevices.getUserMedia({ audio })
            const context = new AudioContext()
            const source = context.createMediaStreamSource(stream)
            await context.resume()
            stream.getAudioTracks()[0]?.addEventListener('ended', stop)
            capture.value = {
                stream,
                context,
                source,
                fine: analyse(context, source, 4096),
                quick: analyse(context, source, 2048),
                track: createSignalTracker(),
            }
        }
        catch (cause) {
            stream?.getTracks().forEach(track => track.stop())
            error.value = cause instanceof DOMException && cause.name === 'NotAllowedError'
                ? 'Micro refusé : autorise-le dans le navigateur, puis réessaie.'
                : 'Micro indisponible dans ce navigateur.'
        }
        isStarting.value = false
    }

    function listen() {
        if (!capture.value) return
        const { fine, quick, track } = capture.value
        for (const { analyser, bins } of [fine, quick]) analyser.getByteFrequencyData(bins)
        return { spectrum: fine, levels: track(fine, quick, bandsOf(frequencies.value)) }
    }

    return { capture, isStarting: readonly(isStarting), error: readonly(error), start, stop, listen }
})
