<template>
  <div class="prm-tree">
    <div class="prm-tree-head">
      <label class="prm-tree-depth">
        {{ $gettext('Steps away') }}
        <select :value="depth" class="oc-text-input" @change="onDepth">
          <option v-for="n in MAX_DEPTH" :key="n" :value="n">{{ n }}</option>
        </select>
      </label>
      <oc-spinner v-if="loading" size="small" />
      <div class="prm-spacer" />
      <oc-button appearance="raw" @click="emit('reload', depth)">
        {{ $gettext('Refresh') }}
      </oc-button>
    </div>

    <p v-if="graph?.truncated" class="prm-tree-notice" role="status">
      {{
        $gettext(
          'This family is larger than the tree can show. Reduce the number of steps to see a complete picture.'
        )
      }}
    </p>

    <p v-if="!layout.nodes.length" class="prm-empty">
      {{ $gettext('No family relationships recorded yet.') }}
    </p>

    <!-- Family and partner links only: the backend walks those groups, so a
         colleague never turns up in a family tree. -->
    <svg
      v-else
      class="prm-tree-canvas"
      :viewBox="`0 0 ${layout.width} ${layout.height}`"
      :aria-label="$gettext('Family tree')"
      role="img"
    >
      <g class="prm-tree-edges">
        <g v-for="edge in layout.edges" :key="edge.id">
          <line :x1="edge.x1" :y1="edge.y1" :x2="edge.x2" :y2="edge.y2" />
          <text :x="(edge.x1 + edge.x2) / 2" :y="(edge.y1 + edge.y2) / 2 - 6">
            {{ relationshipLabel(edge.type, $gettext) }}
          </text>
        </g>
      </g>
      <g class="prm-tree-nodes">
        <g
          v-for="node in layout.nodes"
          :key="node.contact"
          :class="{ 'prm-tree-node--root': node.root }"
          class="prm-tree-node"
          @click="select(node)"
        >
          <circle :cx="node.x" :cy="node.y" r="22" />
          <text :x="node.x" :y="node.y + 40">{{ node.label }}</text>
        </g>
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { layoutGraph, type LaidOutNode } from '../utils/relationship-tree'
import { relationshipLabel } from '../utils/relationship-labels'
import type { RelationshipGraph } from '../types/prm'

/** The backend caps the walk at four steps; offering more would 400. */
const MAX_DEPTH = 4

const props = defineProps<{
  graph: RelationshipGraph | null
  /** Contacts of the address book, to turn UIDs into names. */
  contacts: Array<{ uid: string; displayName: string }>
  loading?: boolean
}>()

const emit = defineEmits<{
  reload: [depth: number]
  navigate: [uid: string]
}>()

const { $gettext } = useGettext()

const depth = computed(() => props.graph?.depth ?? 2)

const byUid = computed(() => new Map(props.contacts.map((c) => [c.uid, c.displayName])))

const layout = computed(() =>
  layoutGraph(props.graph, (uid) => byUid.value.get(uid) ?? '', $gettext('Unknown contact'))
)

function onDepth(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (Number.isFinite(value)) emit('reload', value)
}

/** Only a real contact of this book can be navigated to. */
function select(node: LaidOutNode) {
  if (node.root) return
  if (!byUid.value.has(node.contact)) return
  emit('navigate', node.contact)
}
</script>

<style scoped>
.prm-tree-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.prm-tree-depth {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-spacer {
  flex: 1;
}

.prm-tree-notice {
  font-size: 0.8rem;
  margin: 0 0 0.5rem;
  padding: 0.4rem 0.6rem;
  border-radius: 0.35rem;
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface-variant);
}

.prm-tree-canvas {
  width: 100%;
  max-height: 60vh;
}

.prm-tree-edges line {
  stroke: var(--oc-role-outline-variant);
  stroke-width: 2;
}

.prm-tree-edges text {
  font-size: 11px;
  text-anchor: middle;
  fill: var(--oc-role-on-surface-variant);
}

.prm-tree-node circle {
  fill: var(--oc-role-surface);
  stroke: var(--oc-role-outline-variant);
  stroke-width: 2;
}

.prm-tree-node text {
  font-size: 12px;
  text-anchor: middle;
  fill: var(--oc-role-on-surface);
}

.prm-tree-node:not(.prm-tree-node--root) {
  cursor: pointer;
}

.prm-tree-node--root circle {
  fill: var(--oc-role-primary);
  stroke: var(--oc-role-primary);
}

.prm-tree-node--root text {
  font-weight: 600;
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
