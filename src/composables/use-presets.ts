import { ref } from 'vue'
import { createGlobalState } from '@vueuse/core'
import stored from 'virtual:presets'
import { useSession } from '~/composables/use-session'
import { parseSession } from '~/utils/parse-session'
import { slugify } from '~/utils/slugify'

/** Presets saved as files in `presets/`. Saving needs the development server. */
export const usePresets = createGlobalState(() => {
    const { session } = useSession()
    const presets = ref(stored.map(parseSession))
    const status = ref('')

    const indexOf = (label: string) => presets.value.findIndex(preset => slugify(preset.label) === slugify(label))
    const isExisting = (label: string) => indexOf(label) >= 0

    /** Resolves to whether the file was written. */
    async function save(name: string) {
        const label = name.trim()
        if (!slugify(label)) {
            status.value = 'Donne un nom au preset, avec au moins une lettre ou un chiffre.'
            return false
        }
        const body = JSON.stringify({ ...session.value, label })
        const response = await fetch('/__presets', { method: 'PUT', headers: { 'content-type': 'application/json' }, body }).catch(() => null)
        if (!response?.ok) {
            status.value = 'Preset non enregistré : le serveur de développement ne répond pas.'
            return false
        }
        const preset = parseSession(JSON.parse(body))
        const index = indexOf(label)
        if (index >= 0) presets.value[index] = preset
        else presets.value.push(preset)
        session.value.label = label
        status.value = `« ${label} » enregistré.`
        return true
    }

    return { presets, status, isExisting, save, canSave: import.meta.env.DEV }
})
