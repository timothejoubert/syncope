<script setup lang="ts">
import { computed } from 'vue'
import { useGraph } from '~/composables/use-graph'
import { CHOICE_MODES } from '~/constants/graph'
import { usePresets } from '~/composables/use-presets'
import { useSession } from '~/composables/use-session'
import { isSamePalette, PALETTES, type Palette } from '~/constants/palettes'
import { withPalette } from '~/utils/variations'
import VSetting from '~/components/VSetting.vue'

const COLORS = ['Fond', 'Milieu', 'Encre']

const { session } = useSession()
const { presets } = usePresets()
const { link, vary, fix } = useGraph()

const has = (palettes: Palette[], palette: Palette) => palettes.some(other => isSamePalette(other, palette))
const unique = (palettes: Palette[]) => palettes.reduce<Palette[]>(withPalette, [])

const known = computed(() => unique([
    ...Object.values(PALETTES),
    ...presets.value.flatMap(({ settings, palettes }) => [settings.palette, ...palettes]),
    ...session.value.palettes,
]))

const palette = computed({
    get: () => session.value.settings.palette,
    set: (next) => {
        const previous = palette.value
        session.value.settings.palette = next
        if (!allowed.value) return
        // Forgets the colours passed through while composing a palette.
        const kept = allowed.value.filter(other => !isSamePalette(other, previous) || has(known.value, previous))
        session.value.variations.palette = withPalette(kept, next)
    },
})
const allowed = computed(() => session.value.variations.palette)
const mode = computed({
    get: () => session.value.links.palette ?? (allowed.value ? 'shuffle' : 'fixed'),
    set: (next) => {
        if (next === 'fixed') fix('palette')
        else if (next === 'shuffle') vary('palette')
        else link('palette', next)
    },
})
const shown = computed(() => unique([...known.value, ...(allowed.value ?? []), palette.value]))
const isKept = computed(() => has(session.value.palettes, palette.value))

function setColor(index: number, { target }: Event) {
    const color = (target as HTMLInputElement).value
    palette.value = palette.value.map((current, i) => i === index ? color : current) as unknown as Palette
}

function toggleKept() {
    session.value.palettes = isKept.value
        ? session.value.palettes.filter(other => !isSamePalette(other, palette.value))
        : [...session.value.palettes, palette.value]
}

function toggleAllowed(target: Palette) {
    if (!allowed.value) return
    const next = has(allowed.value, target) ? allowed.value.filter(other => !isSamePalette(other, target)) : [...allowed.value, target]
    session.value.variations.palette = next
    if (next[0] && !has(next, palette.value)) session.value.settings.palette = next[0]
}
</script>

<template>
    <VSetting
        v-model="mode"
        name="palette"
        label="Palette"
        :modes="CHOICE_MODES"
    >
        <template
            v-if="!allowed"
            #inline
        >
            <div :class="$style.colors">
                <input
                    v-for="(label, i) in COLORS"
                    :key="label"
                    type="color"
                    :class="$style.color"
                    :aria-label="label"
                    :title="label"
                    :value="palette[i]"
                    @input="setColor(i, $event)"
                >
            </div>
        </template>
        <template #default>
            <ul :class="$style.palettes">
                <li
                    v-for="(option, i) in shown"
                    :key="option.join()"
                    :class="$style.palette"
                >
                    <button
                        type="button"
                        :class="$style.swatch"
                        :style="{ '--background': option[0], '--middle': option[1], '--ink': option[2] }"
                        :aria-label="`Palette ${i + 1}`"
                        :aria-pressed="isSamePalette(option, palette)"
                        @click="palette = option"
                    />
                    <input
                        v-if="allowed"
                        type="checkbox"
                        :aria-label="`Palette ${i + 1} permise`"
                        :checked="has(allowed, option)"
                        :disabled="allowed.length === 1 && has(allowed, option)"
                        @change="toggleAllowed(option)"
                    >
                </li>
            </ul>
            <button
                v-if="isKept || !has(known, palette)"
                type="button"
                :class="$style.keep"
                @click="toggleKept"
            >
                {{ isKept ? 'Retirer de mes palettes' : 'Garder cette palette' }}
            </button>
        </template>
    </VSetting>
</template>

<style lang="scss" module>
.colors {
    display: grid;
    gap: 0.4rem;
    grid-template-columns: repeat(3, 1fr);
}

.color {
    display: block;
    width: 100%;
    height: $control-height;
    padding: 0;
    border: 1px solid $color-line;
    background: none;
    cursor: pointer;
}

.palettes {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: repeat(auto-fill, minmax(3rem, 1fr));
}

.palette {
    display: grid;
    gap: 0.4rem;
    justify-items: center;
}

.swatch {
    width: 100%;
    background: linear-gradient(90deg, var(--background) 34%, var(--middle) 34% 67%, var(--ink) 67%);

    &[aria-pressed='true'] {
        border: 2px solid $color-ground;
        box-shadow: 0 0 0 2px $color-text;
    }
}
</style>
