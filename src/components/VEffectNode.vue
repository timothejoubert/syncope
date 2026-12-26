<script setup lang="ts">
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
    </VNode>
</template>

<style lang="scss" module>
.root {
    --v-setting-columns: 4rem 1fr 6.75rem;
    --v-setting-options: 1 / -1;

    width: 22rem;
}
</style>
