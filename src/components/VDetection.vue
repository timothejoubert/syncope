<script setup lang="ts">
import { computed } from 'vue'
import { useClipboard, useEventListener } from '@vueuse/core'
import { useDetection } from '~/composables/use-detection'
import type { SongSection } from '~/vendor/beatsense'

const SECTIONS: Record<SongSection, string> = {
    intro: 'Intro',
    quiet: 'Silence ou rythme pas encore trouvé',
    groove: 'Rythme installé',
    buildup: 'Montée',
    turnaround: 'Suspension',
    break: 'Break',
    drop: 'Drop',
    outro: 'Fin de morceau',
}

const { detection, log, score, error, changesImageOnDrop, mark } = useDetection()
const { copy, copied } = useClipboard()

const section = computed(() => {
    const { section, buildup } = detection
    return SECTIONS[section] + (section === 'buildup' ? `, ${Math.round(buildup * 100)} %` : '')
})
const cycles = computed(() => [
    { label: 'Temps', now: detection.beatInBar, length: 4 },
    { label: 'Mesure', now: detection.barInPhrase, length: 8 },
])

const report = () => log.value.map(({ at, type, detail }) => [at, type, detail].join('\t')).join('\n')

useEventListener('keydown', ({ key, repeat, ctrlKey, metaKey, altKey, target }) => {
    // A focused select uses letters to pick an option.
    if (key.toLowerCase() !== 'd' || repeat || ctrlKey || metaKey || altKey || target instanceof HTMLSelectElement) return
    mark()
})
</script>

<template>
    <section :class="$style.root">
        <h2 :class="$style.title">
            Détection
        </h2>
        <p
            v-if="error"
            role="alert"
        >
            {{ error }}
        </p>
        <template v-else>
            <dl :class="$style.readings">
                <dt>Moment</dt>
                <dd>{{ section }}</dd>
                <dt>Tempo</dt>
                <dd>{{ detection.bpm ?? '…' }} BPM <span :class="$style.other">(contrôle : {{ detection.otherBpm ?? '…' }})</span></dd>
                <template
                    v-for="{ label, now, length } in cycles"
                    :key="label"
                >
                    <dt>{{ label }}</dt>
                    <dd :class="$style.cycle">
                        <span :class="$style.count">{{ now || '…' }} / {{ length }}</span>
                        <span
                            v-for="i in length"
                            :key="i"
                            :class="[$style.pip, i === now && $style['pip--now']]"
                            aria-hidden="true"
                        />
                    </dd>
                </template>
                <dt>Drops détectés</dt>
                <dd>{{ score.found + score.extra }}</dd>
            </dl>
            <label :class="$style.option">
                <input
                    v-model="changesImageOnDrop"
                    type="checkbox"
                >
                Nouvelle image à chaque drop
            </label>
            <div :class="$style.actions">
                <button
                    type="button"
                    aria-keyshortcuts="D"
                    @click="mark"
                >
                    Marquer un drop (D)
                </button>
                <button
                    type="button"
                    @click="copy(report())"
                >
                    {{ copied ? 'Copié' : 'Copier le relevé' }}
                </button>
            </div>
            <p role="status">
                <template v-if="score.found + score.missed">
                    Drops marqués : {{ score.found + score.missed }}. Repérés : {{ score.found }}. Ratés : {{ score.missed }}. En trop : {{ score.extra }}.
                </template>
            </p>
        </template>
    </section>
</template>

<style lang="scss" module>
.root {
    display: grid;
    gap: 0.9rem;
}

.title {
    font-size: 1.15rem;
}

.readings {
    display: grid;
    margin: 0;
    font-variant-numeric: tabular-nums;
    gap: 0.3rem 1rem;
    grid-template-columns: auto 1fr;

    dt {
        font-weight: 600;
    }

    dd {
        margin: 0;
    }
}

.other {
    white-space: nowrap;
}

.cycle {
    display: flex;
    align-items: center;
    gap: 0.3rem;
}

.count {
    width: 3.5em;
}

.pip {
    width: 0.8rem;
    height: 0.8rem;
    border: 1px solid;
}

.pip--now {
    background: currentcolor;
}

.option {
    display: flex;
    min-height: $control-height;
    align-items: center;
    gap: 0.6rem;

    input {
        width: 1.25rem;
        height: 1.25rem;
        accent-color: $color-pink;
    }
}

.actions {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: 1fr 1fr;
}
</style>
