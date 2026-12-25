import { readonly, ref, shallowRef } from 'vue'
import { createGlobalState } from '@vueuse/core'
import { createSignalTracker } from '~/utils/track-signals'

interface Capture {
    stream: MediaStream
    context: AudioContext
    source: MediaStreamAudioSourceNode
    analyser: AnalyserNode
    bins: Uint8Array<ArrayBuffer>
    track: ReturnType<typeof createSignalTracker>
}

/** Sound is analysed in the page: nothing is recorded or sent. */
export const useMicrophone = createGlobalState(() => {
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
            const analyser = new AnalyserNode(context, { fftSize: 2048, smoothingTimeConstant: 0.5 })
            const source = context.createMediaStreamSource(stream)
            source.connect(analyser)
            await context.resume()
            stream.getAudioTracks()[0]?.addEventListener('ended', stop)
            capture.value = {
                stream,
                context,
                source,
                analyser,
                bins: new Uint8Array(analyser.frequencyBinCount),
                track: createSignalTracker(context.sampleRate / analyser.fftSize),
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
        const { analyser, bins, track, context } = capture.value
        analyser.getByteFrequencyData(bins)
        return { bins, hertzPerBin: context.sampleRate / analyser.fftSize, ...track(bins) }
    }

    return { capture, isStarting: readonly(isStarting), error: readonly(error), start, stop, listen }
})
