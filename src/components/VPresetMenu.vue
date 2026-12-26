<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { usePresets } from '~/composables/use-presets'

const MARGIN = 8

const { presets, status, save, rename, duplicate, remove, move } = usePresets()
const emit = defineEmits<{ move: [index: number] }>()

const dialog = useTemplateRef('dialog')
const label = ref('')
const name = ref('')
const step = ref<'actions' | 'rename' | 'replace' | 'remove'>('actions')
const index = computed(() => presets.value.findIndex(preset => preset.label === label.value))
const position = ref({ left: '0px', top: '0px' })

// A modal dialog rather than a popover, which is not widely available yet.
async function open(target: string, x: number, y: number) {
    label.value = target
    step.value = 'actions'
    status.value = ''
    await nextTick()
    dialog.value?.showModal()
    const { width, height } = dialog.value?.getBoundingClientRect() ?? { width: 0, height: 0 }
    position.value = {
        left: `${Math.max(MARGIN, Math.min(x, innerWidth - width - MARGIN))}px`,
        top: `${Math.max(MARGIN, Math.min(y, innerHeight - height - MARGIN))}px`,
    }
}

const close = () => dialog.value?.close()

async function go(next: typeof step.value) {
    name.value = label.value
    step.value = next
    await nextTick()
    // The button that had the focus is gone.
    const target = dialog.value?.querySelector<HTMLElement>('input, [data-cancel]')
    target?.focus()
    if (target instanceof HTMLInputElement) target.select()
}

async function run(action: Promise<boolean>) {
    if (await action) close()
}

/** The menu stays open, to move by several places. */
async function shift(step: number) {
    if (await move(index.value, index.value + step)) emit('move', index.value)
}

function submit() {
    if (step.value === 'rename') run(rename(label.value, name.value))
    else if (step.value === 'replace') run(save(label.value))
    else run(remove(label.value))
}

/** The padding is on the content, so a click that reaches the dialog itself is on its backdrop. */
function dismiss({ target }: Event) {
    if (target === dialog.value) close()
}

defineExpose({ open })
</script>

<template>
    <dialog
        ref="dialog"
        :class="$style.root"
        :style="position"
        :aria-label="`Actions pour ${label}`"
        @click="dismiss"
        @contextmenu.prevent="dismiss"
    >
        <div
            v-if="step === 'actions'"
            :class="$style.actions"
        >
            <button
                type="button"
                @click="go('rename')"
            >
                Renommer…
            </button>
            <button
                type="button"
                @click="run(duplicate(label))"
            >
                Dupliquer
            </button>
            <button
                type="button"
                :aria-disabled="index <= 0"
                @click="shift(-1)"
            >
                Déplacer à gauche
            </button>
            <button
                type="button"
                :aria-disabled="index >= presets.length - 1"
                @click="shift(1)"
            >
                Déplacer à droite
            </button>
            <p
                role="status"
                :class="$style.status"
            >
                Place {{ index + 1 }} sur {{ presets.length }}
            </p>
            <button
                type="button"
                @click="go('replace')"
            >
                Remplacer par le réglage actuel…
            </button>
            <button
                type="button"
                @click="go('remove')"
            >
                Supprimer…
            </button>
            <p
                role="status"
                :class="$style.status"
            >
                {{ status }}
            </p>
        </div>
        <form
            v-else
            :class="$style.form"
            @submit.prevent="submit"
        >
            <label
                v-if="step === 'rename'"
                :class="$style.wide"
            >
                Nom du preset
                <input
                    v-model="name"
                    type="text"
                    autocomplete="off"
                >
            </label>
            <p
                v-else
                :class="$style.wide"
            >
                {{ step === 'replace' ? `Remplacer « ${label} » par ce qui est à l’écran ?` : `Supprimer « ${label} » ?` }}
                Le fichier actuel sera perdu.
            </p>
            <button
                type="button"
                data-cancel
                @click="close"
            >
                Annuler
            </button>
            <button type="submit">
                {{ { rename: 'Renommer', replace: 'Remplacer', remove: 'Supprimer' }[step] }}
            </button>
            <p
                role="status"
                :class="[$style.wide, $style.status]"
            >
                {{ status }}
            </p>
        </form>
    </dialog>
</template>

<style lang="scss" module>
.root {
    position: fixed;
    width: 18rem;
    padding: 0;
    border: 1px solid $color-line;
    margin: 0;
    background: $color-ground;
    color: inherit;

    // The image stays visible.
    &::backdrop {
        background: none;
    }
}

.actions {
    display: grid;

    > button {
        border: 0;
        text-align: left;

        &:hover {
            background: $color-surface;
        }

        // Not `disabled`, which would drop the focus on reaching an end.
        &[aria-disabled='true'] {
            background: none;
            color: $color-muted;
            cursor: default;
        }

        &:focus-visible {
            outline-offset: -3px;
        }
    }
}

.form {
    display: grid;
    padding: 1rem;
    gap: 0.75rem;
    grid-template-columns: 1fr 1fr;
}

.wide {
    grid-column: 1 / -1;
}

.status {
    color: $color-muted;

    &:empty {
        display: none;
    }
}

.actions > .status {
    padding: 0.5rem 0.75rem;
}
</style>
