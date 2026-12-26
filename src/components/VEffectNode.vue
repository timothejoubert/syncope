<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { EFFECTS, type EffectKey } from '~/constants/graph'
import VChoiceSetting from '~/components/VChoiceSetting.vue'
import VInput from '~/components/VInput.vue'
import VNode from '~/components/VNode.vue'
import VPaletteSetting from '~/components/VPaletteSetting.vue'

defineProps<{
    name: EffectKey
    isSelected: boolean
}>()

defineEmits<{ remove: [] }>()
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
        <VChoiceSetting
            v-for="key in EFFECTS[name].choices"
            :key="key"
            :name="key"
        />
        <VPaletteSetting v-if="name === 'color'" />
        <VInput
            v-for="key in EFFECTS[name].inputs"
            :key="key"
            :name="key"
        />
        <!-- Reduced, the node has no inputs to aim at: it only holds the ends of its cables. -->
        <template #connectors="{ isCollapsed }">
            <template v-if="isCollapsed">
                <Handle
                    v-for="key in EFFECTS[name].inputs"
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
