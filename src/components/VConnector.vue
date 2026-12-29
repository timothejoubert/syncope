<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { useLinking, type Connector } from '~/composables/use-linking'

const props = defineProps<{
    end: Connector
    label: string
    isLinked?: boolean
}>()

const { isStart, pick } = useLinking()
const isPicked = computed(() => isStart(props.end))
</script>

<template>
    <!-- Vue Flow draws a `div`. Its keys stop here: on a node, they would select it. -->
    <Handle
        :id="'key' in end ? end.key : undefined"
        :type="'key' in end ? 'target' : 'source'"
        :position="'key' in end ? Position.Left : Position.Right"
        role="button"
        tabindex="0"
        :aria-label="label"
        :aria-pressed="isPicked"
        :class="[isLinked && 'v-handle-linked', isPicked && 'v-handle-picked']"
        @click="pick(end)"
        @keydown.enter.space.prevent.stop="!$event.repeat && pick(end)"
    />
</template>
