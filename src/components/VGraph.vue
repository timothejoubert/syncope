<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { onKeyStroke } from '@vueuse/core'
import { ConnectionMode, Panel, useNodesInitialized, useVueFlow, VueFlow, type Connection, type NodeChange } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import { useCollapsed } from '~/composables/use-collapsed'
import { useGraph } from '~/composables/use-graph'
import { useSession } from '~/composables/use-session'
import { EFFECT_KEYS, EFFECTS, SOURCE_TYPES, type EffectKey } from '~/constants/graph'
import { MOTION_KEYS, MOTION_RANGES, type MotionKey } from '~/constants/motions'
import { layOut } from '~/utils/lay-out'
import { sourceNames } from '~/utils/source-names'
import VCable from '~/components/VCable.vue'
import VEffectNode from '~/components/VEffectNode.vue'
import VSourceNode from '~/components/VSourceNode.vue'

const { session } = useSession()
const { addSource, addEffect, link, remove } = useGraph()
const { dimensions, screenToFlowCoordinate, vueFlowRef, getNodes, getSelectedNodes, getSelectedEdges, addSelectedNodes, removeSelectedElements, fitView } = useVueFlow()

const collapsed = useCollapsed()
const ORIGIN = { x: 0, y: 0 }
const positionOf = (id: string) => session.value.positions[id] ?? ORIGIN
const nodes = computed(() => [
    ...session.value.sources.map(({ id }) => ({ id, type: 'source', position: positionOf(id), dragHandle: '.v-node-handle' })),
    ...session.value.effects.map(id => ({ id, type: 'effect', position: positionOf(id), dragHandle: '.v-node-handle' })),
])
const names = computed(() => sourceNames(session.value.sources))
const edges = computed(() => MOTION_KEYS.flatMap((key) => {
    const input = session.value.inputs[key]
    const target = session.value.effects.find(effect => EFFECTS[effect].inputs.includes(key))
    return input && target ? [{ id: key, type: 'cable', source: input.source, target, targetHandle: key, updatable: collapsed.value.includes(target) ? false : 'target' as const, ariaLabel: `${names.value[input.source]} vers ${MOTION_RANGES[key].label}` }] : []
}))
const sources = computed(() => Object.fromEntries(session.value.sources.map(source => [source.id, source])))
const missing = computed(() => EFFECT_KEYS.filter(key => !session.value.effects.includes(key)))

function connect({ source, targetHandle }: Connection, from?: string) {
    if (targetHandle) link(targetHandle as MotionKey, source, from as MotionKey | undefined)
}

// Pulling a cable out of an input and dropping it nowhere removes it.
let isPlugged = true
function move(edge: string, connection: Connection) {
    isPlugged = true
    connect(connection, edge)
}
function drop(edge: string) {
    if (!isPlugged) remove([], [edge as MotionKey])
    isPlugged = true
}

function savePositions(changes: NodeChange[]) {
    for (const change of changes) {
        if (change.type === 'position' && !change.dragging) {
            const node = getNodes.value.find(({ id }) => id === change.id)
            if (node) session.value.positions[node.id] = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
        }
    }
}

/** New nodes land in the middle of the view, each a little lower than the last. */
function middle() {
    const { left = 0, top = 0 } = vueFlowRef.value?.getBoundingClientRect() ?? {}
    const { x, y } = screenToFlowCoordinate({ x: left + dimensions.value.width / 2, y: top + dimensions.value.height / 3 })
    const shift = (nodes.value.length % 5) * 32
    return { x: Math.round(x + shift), y: Math.round(y + shift) }
}

/** Selected, so that it comes in front of the others. */
async function select(id: string) {
    await nextTick()
    removeSelectedElements()
    addSelectedNodes(getNodes.value.filter(node => node.id === id))
}

const isAllCollapsed = computed(() => nodes.value.every(({ id }) => collapsed.value.includes(id)))
function toggleAll() {
    collapsed.value = isAllCollapsed.value ? [] : nodes.value.map(({ id }) => id)
}

async function tidy() {
    const boxes = getNodes.value.map(({ id, type, dimensions }) => ({ id, type, ...dimensions }))
    session.value.positions = layOut(boxes.filter(({ type }) => type === 'source'), boxes.filter(({ type }) => type === 'effect'))
    await nextTick()
    frameAll()
}

function frameAll() {
    // Clear of the buttons at the bottom.
    fitView({ padding: { x: '24px', top: '24px', bottom: '88px' }, maxZoom: 1 })
}

// A preset saved before the graph has no positions, and the layout needs the size of its nodes.
const isMeasured = useNodesInitialized()
watch([isMeasured, () => session.value.positions], async () => {
    // Vue Flow ignores a second change of its nodes within the same tick.
    await nextTick()
    if (isMeasured.value && !Object.keys(session.value.positions).length) tidy()
}, { flush: 'post' })

onKeyStroke(['Backspace', 'Delete'], (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
    remove(getSelectedNodes.value.map(({ id }) => id), getSelectedEdges.value.map(({ id }) => id as MotionKey))
})
</script>

<template>
    <VueFlow
        :nodes="nodes"
        :edges="edges"
        :class="$style.root"
        :connection-mode="ConnectionMode.Strict"
        :delete-key-code="null"
        :min-zoom="0.25"
        :max-zoom="1.5"
        :edge-updater-radius="14"
        :connection-radius="30"
        pan-on-scroll
        elevate-edges-on-select
        @init="frameAll"
        @connect="connect($event)"
        @edge-update-start="isPlugged = false"
        @edge-update="move($event.edge.id, $event.connection)"
        @edge-update-end="drop($event.edge.id)"
        @nodes-change="savePositions"
    >
        <template #node-source="{ id, selected }">
            <VSourceNode
                v-if="sources[id]"
                :source="sources[id]"
                :label="names[id] ?? ''"
                :is-selected="selected"
                @remove="remove([id])"
            />
        </template>
        <template #node-effect="{ id, selected }">
            <VEffectNode
                :name="id as EffectKey"
                :is-selected="selected"
                @remove="remove([id])"
            />
        </template>
        <template #edge-cable="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, sourceNode, targetNode, selected }">
            <VCable
                v-bind="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }"
                :is-selected="selected || sourceNode.selected || targetNode.selected"
            />
        </template>
        <template #connection-line="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }">
            <VCable v-bind="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }" />
        </template>
        <Panel
            position="bottom-left"
            :class="$style.tools"
        >
            <div
                role="group"
                aria-label="Ajouter une source"
                :class="$style.group"
            >
                <button
                    v-for="(label, type) in SOURCE_TYPES"
                    :key="type"
                    type="button"
                    @click="select(addSource(type, middle()))"
                >
                    + {{ label }}
                </button>
            </div>
            <div
                v-if="missing.length"
                role="group"
                aria-label="Ajouter un effet"
                :class="$style.group"
            >
                <button
                    v-for="key in missing"
                    :key="key"
                    type="button"
                    @click="select(addEffect(key, middle()))"
                >
                    + {{ EFFECTS[key].label }}
                </button>
            </div>
            <div :class="$style.group">
                <button
                    type="button"
                    @click="toggleAll"
                >
                    {{ isAllCollapsed ? 'Tout déplier' : 'Tout réduire' }}
                </button>
                <button
                    type="button"
                    @click="tidy"
                >
                    Ranger
                </button>
            </div>
        </Panel>
    </VueFlow>
</template>

<style lang="scss" module>
.root {
    // Vue Flow only gives its handles a position: size, colour and target are ours.
    :global(.vue-flow__handle) {
        width: 1.125rem;
        height: 1.125rem;
        border: 3px solid $color-ground;
        border-radius: 50%;
        background: $color-line;
        box-shadow: 0 0 0 1px $color-line;
        cursor: crosshair;

        &:hover,
        &:global(.connecting) {
            background: $color-text;
        }
    }

    // Lets the pointer reach the end of the cable, to pull it out.
    :global(.vue-flow__handle.v-handle-linked) {
        pointer-events: none;
    }

    // The end of a cable stops short of the connector: this puts its grab area over it.
    :global(.vue-flow__edgeupdater) {
        cursor: grab;
        transform: translateX(1rem);
    }
}

.tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.5rem;
}

.group {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
}
</style>
