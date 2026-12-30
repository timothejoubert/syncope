import { computed, ref } from 'vue'
import { createGlobalState } from '@vueuse/core'
import stored from 'virtual:presets'
import { useSession } from '~/composables/use-session'
import { parseGraph, type GraphSession } from '~/utils/parse-graph'
import { slugify } from '~/utils/slugify'
import { stepIndex } from '~/utils/step-index'

/** Without the layout: moving a node does not change the preset. */
const contentOf = (session: GraphSession) => JSON.stringify({ ...parseGraph(JSON.parse(JSON.stringify(session))), positions: null })

/** Presets saved as files in `presets/`. Saving needs the development server. */
export const usePresets = createGlobalState(() => {
    const { session, load } = useSession()
    const presets = ref(stored.map(parseGraph))
    const status = ref('')

    const indexOf = (label: string) => presets.value.findIndex(preset => slugify(preset.label) === slugify(label))
    const isExisting = (label: string) => indexOf(label) >= 0

    /** Whether the current session has changes its preset lacks. `undefined` when it comes from none. */
    const isModified = computed(() => {
        const preset = presets.value[indexOf(session.value.label)]
        return preset && contentOf(preset) !== contentOf(session.value)
    })

    function loadNext(step: 1 | -1) {
        const preset = presets.value[stepIndex(indexOf(session.value.label), step, presets.value.length)]
        if (preset) load(preset)
    }

    async function send(method: 'PUT' | 'DELETE' | 'POST', content: object) {
        const body = JSON.stringify(content)
        const response = await fetch('/__presets', { method, headers: { 'content-type': 'application/json' }, body }).catch(() => null)
        if (!response?.ok) status.value = 'Rien n’a été changé : le serveur de développement ne répond pas.'
        return !!response?.ok
    }

    const saveOrder = () => send('POST', presets.value.map(preset => slugify(preset.label)))

    function isNamed(label: string) {
        if (slugify(label)) return true
        status.value = 'Donne un nom au preset, avec au moins une lettre ou un chiffre.'
        return false
    }

    // Each action below resolves to whether it was done.

    async function save(name: string) {
        const label = name.trim()
        if (!isNamed(label)) return false
        const preset = parseGraph(JSON.parse(JSON.stringify({ ...session.value, label })))
        if (!await send('PUT', preset)) return false
        const index = indexOf(label)
        if (index >= 0) presets.value[index] = preset
        else {
            presets.value.push(preset)
            await saveOrder()
        }
        session.value.label = label
        status.value = `« ${label} » enregistré.`
        return true
    }

    async function rename(former: string, name: string) {
        const label = name.trim()
        if (!isNamed(label)) return false
        const index = indexOf(former)
        const preset = presets.value[index]
        if (!preset) return false
        const isSameFile = slugify(label) === slugify(former)
        if (!isSameFile && isExisting(label)) {
            status.value = `« ${label} » existe déjà.`
            return false
        }
        const renamed = { ...preset, label }
        // Written before the old file goes, so a failure never loses the preset.
        if (!await send('PUT', renamed)) return false
        presets.value[index] = renamed
        if (session.value.label === former) session.value.label = label
        if (!isSameFile) await saveOrder()
        if (!isSameFile && !await send('DELETE', { label: former })) {
            status.value = `« ${label} » enregistré, mais l’ancien fichier « ${former} » n’a pas pu être supprimé.`
            return true
        }
        status.value = `« ${former} » renommé en « ${label} ».`
        return true
    }

    async function duplicate(former: string) {
        const index = indexOf(former)
        const preset = presets.value[index]
        if (!preset) return false
        let label = `${former} copie`
        for (let i = 2; isExisting(label); i++) label = `${former} copie ${i}`
        const copy = parseGraph(JSON.parse(JSON.stringify({ ...preset, label })))
        if (!await send('PUT', copy)) return false
        presets.value.splice(index + 1, 0, copy)
        await saveOrder()
        status.value = `« ${label} » créé.`
        return true
    }

    async function remove(label: string) {
        if (!await send('DELETE', { label })) return false
        presets.value.splice(indexOf(label), 1)
        await saveOrder()
        status.value = `« ${label} » supprimé.`
        return true
    }

    async function move(from: number, to: number) {
        const former = presets.value
        const preset = former[from]
        if (!preset || !former[to]) return false
        const moved = former.filter(other => other !== preset)
        moved.splice(to, 0, preset)
        presets.value = moved
        if (await saveOrder()) return true
        presets.value = former
        return false
    }

    return { presets, status, isExisting, isModified, loadNext, save, rename, duplicate, remove, move, canSave: import.meta.env.DEV }
})
