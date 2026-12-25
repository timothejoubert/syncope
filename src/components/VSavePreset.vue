<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'

const { session } = useSession()
const { status, isExisting, save } = usePresets()

const dialog = useTemplateRef('dialog')
const label = ref('')

function open() {
    label.value = session.value.label
    status.value = ''
    dialog.value?.showModal()
}

async function submit() {
    if (await save(label.value)) dialog.value?.close()
}
</script>

<template>
    <button
        type="button"
        @click="open"
    >
        Enregistrer…
    </button>
    <dialog
        ref="dialog"
        :class="$style.root"
        aria-label="Enregistrer le preset"
    >
        <form
            :class="$style.form"
            @submit.prevent="submit"
        >
            <label :class="$style.name">
                Nom du preset
                <input
                    v-model="label"
                    type="text"
                    autocomplete="off"
                >
            </label>
            <button
                type="button"
                @click="dialog?.close()"
            >
                Annuler
            </button>
            <button type="submit">
                {{ isExisting(label) ? 'Remplacer' : 'Enregistrer' }}
            </button>
            <p
                role="status"
                :class="$style.name"
            >
                {{ status }}
            </p>
        </form>
    </dialog>
</template>

<style lang="scss" module>
.root {
    width: min(24rem, 100% - 2rem);
    padding: 1.25rem;
    border: 1px solid $color-line;
    background: $color-ground;
    color: inherit;

    // The image stays visible while naming it.
    &::backdrop {
        background: none;
    }
}

.form {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: 1fr 1fr;
}

.name {
    grid-column: 1 / -1;

    &:empty {
        display: none;
    }
}
</style>
