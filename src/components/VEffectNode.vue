<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { useSession } from '~/composables/use-session'
import { EFFECTS, targetsOf, type EffectKey } from '~/constants/graph'
import VChoiceSetting from '~/components/VChoiceSetting.vue'
import VInput from '~/components/VInput.vue'
import VNode from '~/components/VNode.vue'
import VPaletteSetting from '~/components/VPaletteSetting.vue'

defineProps<{
    name: EffectKey
    isSelected: boolean
}>()

defineEmits<{ remove: [] }>()

const { session } = useSession()
</script>

<template>
    <VNode
        :id="name"
        :class="$style.root"
        :label="EFFECTS[name].label"
        :is-selected="isSelected"
        :is-removable="EFFECTS[name].start !== undefined"
        @remove="$emit('remove')"
    >
        <template
            v-for="key in EFFECTS[name].choices"
            :key="key"
        >
            <VPaletteSetting v-if="key === 'palette'" />
            <VChoiceSetting
                v-else
                :name="key"
            />
        </template>
        <VInput
            v-for="key in EFFECTS[name].inputs"
            :key="key"
            :name="key"
        />
        <p v-if="name === 'wave' && !session.effects.some(effect => effect.startsWith('deformation'))">
            Sans effet : aucune déformation à modifier.
        </p>
        <!-- Reduced, the node has no inputs to aim at: it only holds the ends of its cables. -->
        <template #connectors="{ isCollapsed }">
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
