<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useSession } from '~/composables/use-session'
import { effectLabel, isDeformation, isLinkKey, isRemovable, isWave, isWaveKey, settingLabel, targetsOf, type EffectId } from '~/constants/graph'
import VChoiceSetting from '~/components/VChoiceSetting.vue'
import VConnector from '~/components/VConnector.vue'
import VInput from '~/components/VInput.vue'
import VNode from '~/components/VNode.vue'
import VPaletteSetting from '~/components/VPaletteSetting.vue'
import VSetting from '~/components/VSetting.vue'

const props = defineProps<{
    name: EffectId
    isSelected: boolean
}>()

defineEmits<{ remove: [] }>()

const { session } = useSession()
const label = computed(() => effectLabel(props.name))
const isIdle = computed(() => isWave(props.name) && !Object.values(session.value.waves).includes(props.name))
</script>

<template>
    <VNode
        :id="name"
        :class="$style.root"
        :label="label"
        :is-selected="isSelected"
        :is-removable="isRemovable(name)"
        @remove="$emit('remove')"
    >
        <template
            v-for="key in targetsOf(name)"
            :key="key"
        >
            <VPaletteSetting v-if="key === 'palette'" />
            <VSetting
                v-else-if="isWaveKey(key)"
                :name="key"
                :label="settingLabel(key)"
                :value="isDeformation(name) && session.waves[name] ? undefined : 'aucune'"
            />
            <VChoiceSetting
                v-else-if="isLinkKey(key)"
                :name="key"
            />
            <VInput
                v-else
                :name="key"
            />
        </template>
        <p v-if="isIdle">
            Sans effet : à relier à l’entrée Onde d’une déformation.
        </p>
        <template #connectors="{ isCollapsed }">
            <!-- Reduced, the node has no inputs to aim at: it only holds the ends of its cables. -->
            <template v-if="isCollapsed">
                <Handle
                    v-for="key in targetsOf(name)"
                    :id="key"
                    :key="key"
                    type="target"
                    :position="Position.Left"
                    :connectable="false"
                />
            </template>
            <VConnector
                v-if="isWave(name)"
                :end="{ source: name }"
                :label="`Relier ${label}`"
            />
        </template>
    </VNode>
</template>

<style lang="scss" module>
.root {
    --v-setting-columns: 4rem 1fr 6.75rem;
    --v-setting-options: 1 / -1;
    --v-node-width: 22rem;
}
</style>
