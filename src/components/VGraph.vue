<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { onKeyStroke } from '@vueuse/core'
import { ConnectionMode, Panel, useNodesInitialized, useVueFlow, VueFlow, type Connection, type GraphEdge, type MouseTouchEvent, type NodeChange } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import { useCollapsed } from '~/composables/use-collapsed'
import { useGraph } from '~/composables/use-graph'
import { useLinking } from '~/composables/use-linking'
import { useSession } from '~/composables/use-session'
import { canLink, EFFECT_TYPES, effectLabel, EFFECTS, isWave, isWaveKey, nodeOf, settingLabel, SOURCE_TYPES, targetsOf, type Cable, type EffectId, type TargetKey } from '~/constants/graph'
import { layOut, makeRoom } from '~/utils/lay-out'
import { sourceNames } from '~/utils/source-names'
import VCable from '~/components/VCable.vue'
import VEffectNode from '~/components/VEffectNode.vue'
import VSourceNode from '~/components/VSourceNode.vue'

const { session } = useSession()
const { addSource, nextId, addEffect, sourcesOf, link, remove } = useGraph()
const { start, cancel } = useLinking()
const { dimensions, screenToFlowCoordinate, vueFlowRef, getNodes, getSelectedNodes, getSelectedEdges, addSelectedNodes, removeSelectedElements, updateNodeInternals, fitView } = useVueFlow()

const collapsed = useCollapsed()
const ORIGIN = { x: 0, y: 0 }
const positionOf = (id: string) => session.value.positions[id] ?? ORIGIN
const nodes = computed(() => [
    ...session.value.sources.map(({ id }) => ({ id, type: 'source', position: positionOf(id), dragHandle: '.v-node-handle' })),
    ...session.value.effects.map(id => ({ id, type: 'effect', position: positionOf(id), dragHandle: '.v-node-handle' })),
])
const names = computed(() => sourceNames(session.value))
const labelOf = (key: TargetKey) => `${settingLabel(key)} (${effectLabel(nodeOf(key))})`
const edges = computed(() => session.value.effects.flatMap(target => targetsOf(target).flatMap(key =>
    sourcesOf(key).map(source => ({
        id: `${key}:${source}`,
        type: 'cable',
        source,
        target,
        targetHandle: key,
        data: { isOff: [source, target].some(id => session.value.disabled.includes(id)) },
        updatable: collapsed.value.includes(target) ? false : 'target' as const,
        ariaLabel: `${names.value[source]} vers ${labelOf(key)}`,
    })))))
const sources = computed(() => Object.fromEntries(session.value.sources.map(source => [source.id, source])))
/** Those that can still be added, with the id each would take. */
const addable = computed(() => EFFECT_TYPES.flatMap((type) => {
    const id = nextId(type)
    return id ? [{ id, label: EFFECTS[type].label }] : []
}))

const cableOf = ({ source, targetHandle }: Pick<Connection, 'source' | 'targetHandle'>): Cable => ({ key: targetHandle as TargetKey, source })

/**
 * Grabbing a linked connector pulls its cable. The end of the cable lies under it, and other cables may cross over that end,
 * so the press is passed on: to the cable of the selected source, or else to the last one.
 */
function pull(event: MouseEvent) {
    const connector = (event.target as HTMLElement).closest<HTMLElement>('.v-handle-linked')
    if (!connector || event.button !== 0) return
    const cables = edges.value.filter(({ targetHandle }) => targetHandle === connector.dataset.handleid)
    const cable = cables.find(({ source }) => getSelectedNodes.value.some(({ id }) => id === source)) ?? cables.at(-1)
    const end = vueFlowRef.value?.querySelector(`[data-id="${cable?.id}"] .vue-flow__edgeupdater-target`)
    if (!end) return
    event.stopPropagation()
    end.dispatchEvent(new MouseEvent('mousedown', event))
}

// Dropping a pulled cable nowhere removes it. A click is not a pull.
let grabbedAt: MouseTouchEvent | null = null
const distance = (a: MouseTouchEvent, b: MouseTouchEvent) => 'clientX' in a && 'clientX' in b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : Infinity

function move(edge: GraphEdge, connection: Connection) {
    grabbedAt = null
    link(cableOf(connection), cableOf(edge))
}
function drop(edge: GraphEdge, event: MouseTouchEvent) {
    if (grabbedAt && distance(grabbedAt, event) > 5) remove([], [cableOf(edge)])
    grabbedAt = null
}

const heights = new Map<string, number>()

function pushBelow(id: string, height: number) {
    const former = heights.get(id)
    heights.set(id, height)
    if (former === undefined || height <= former || !Object.keys(session.value.positions).length) return
    const boxes = getNodes.value.map(({ id, position, dimensions }) => ({ id, ...position, ...dimensions }))
    Object.assign(session.value.positions, makeRoom(boxes, id, former))
}

function saveChanges(changes: NodeChange[]) {
    for (const change of changes) {
        if (change.type === 'dimensions' && change.dimensions) pushBelow(change.id, change.dimensions.height)
        if (change.type === 'remove') heights.delete(change.id)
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
    session.value.positions = layOut(
        boxes.filter(({ type }) => type === 'source'),
        boxes.filter(({ id }) => isWave(id)),
        boxes.filter(({ id, type }) => type === 'effect' && !isWave(id)),
    )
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
    updateNodeInternals()
    if (isMeasured.value && !Object.keys(session.value.positions).length) tidy()
}, { flush: 'post' })

// Vue Flow only follows connectors when a node changes size, not when they swap places inside.
watch(edges, async () => {
    await nextTick()
    updateNodeInternals()
}, { flush: 'post' })

const hint = computed(() => {
    if (!start.value) return ''
    const [name, other] = 'source' in start.value
        ? [names.value[start.value.source], isWave(start.value.source) ? 'l’entrée Onde de la déformation' : 'le paramètre']
        : [labelOf(start.value.key), isWaveKey(start.value.key) ? 'l’onde' : 'la source']
    return `${name} : choisis ${other} à relier ou à débrancher. Échap pour annuler.`
})
function cancelOutside({ target }: MouseEvent) {
    if (!(target as Element).closest('.vue-flow__handle')) cancel()
}
onKeyStroke('Escape', cancel)

onKeyStroke(['Backspace', 'Delete'], (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
    remove(getSelectedNodes.value.map(({ id }) => id), getSelectedEdges.value.map(cableOf))
})
</script>

<template>
    <VueFlow
        :nodes="nodes"
        :edges="edges"
        :class="$style.root"
        :connection-mode="ConnectionMode.Strict"
        :delete-key-code="null"
        :connect-on-click="false"
        :min-zoom="0.25"
        :max-zoom="1.5"
        :edge-updater-radius="14"
        :connection-radius="30"
        :is-valid-connection="connection => canLink(cableOf(connection))"
        pan-on-scroll
        elevate-edges-on-select
        @init="frameAll"
        @connect="link(cableOf($event)); cancel()"
        @click="cancelOutside"
        @mousedown.capture="pull"
        @edge-update-start="grabbedAt = $event.event"
        @edge-update="move($event.edge, $event.connection)"
        @edge-update-end="drop($event.edge, $event.event)"
        @nodes-change="saveChanges"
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
                :name="id as EffectId"
                :is-selected="selected"
                @remove="remove([id])"
            />
        </template>
        <template #edge-cable="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, sourceNode, targetNode, selected, data }">
            <VCable
                v-bind="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }"
                :is-selected="selected || sourceNode.selected || targetNode.selected"
                :is-off="data.isOff"
            />
        </template>
        <template #connection-line="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }">
            <VCable v-bind="{ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition }" />
        </template>
        <Panel
            position="bottom-left"
            :class="$style.tools"
        >
            <p
                role="status"
                :class="$style.hint"
            >
                <span v-if="hint">{{ hint }}</span>
            </p>
            <div
                role="group"
                aria-label="Ajouter une source"
                :class="$style.group"
            >
                <span aria-hidden="true">Sources</span>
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
                v-if="addable.length"
                role="group"
                aria-label="Ajouter un effet"
                :class="$style.group"
            >
                <span aria-hidden="true">Effets</span>
                <button
                    v-for="{ id, label } in addable"
                    :key="id"
                    type="button"
                    @click="select(addEffect(id, middle()))"
                >
                    + {{ label }}
                </button>
            </div>
        </Panel>
        <Panel position="bottom-right">
            <div
                role="group"
                aria-label="Disposer les nodes"
                :class="$style.group"
            >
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
        &:global(.connecting),
        &:global(.v-handle-picked) {
            background: $color-text;
        }
    }

    :global(.vue-flow__edgeupdater),
    :global(.vue-flow__handle.v-handle-linked) {
        cursor: grab;
    }
}

.tools {
    display: flex;

    // Beside the buttons on the right.
    max-width: calc(100% - 17rem);
    flex-wrap: wrap;
    align-items: end;
    gap: 0.75rem;
}

.hint {
    flex-basis: 100%;

    > span {
        padding: 0.5rem 0.75rem;
        background: $color-ground;
    }
}

.group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    padding: 0.5rem;
    background: $color-ground;
    gap: 0.5rem;

    > span {
        color: $color-muted;
        padding-inline: 0.25rem;
    }
}
</style>
