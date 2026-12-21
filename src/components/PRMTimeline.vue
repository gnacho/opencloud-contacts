<template>
  <div class="prm-timeline">
    <p v-if="!entries.length" class="prm-empty">{{ $gettext('Nothing has happened yet.') }}</p>

    <ol v-else class="prm-track">
      <li v-for="entry in entries" :key="`${entry.kind}-${entry.id}`" class="prm-event">
        <span class="prm-event-dot" :class="`prm-event-dot--${entry.kind}`">
          <oc-icon :name="iconFor(entry.kind)" size="small" />
        </span>
        <div class="prm-event-main">
          <span class="prm-event-head">
            <span class="prm-event-title">{{ entry.title }}</span>
            <span class="prm-event-kind">{{ kindLabel(entry.kind) }}</span>
          </span>
          <span class="prm-event-when" :title="formatInstantLong(entry.at, locale)">
            {{ formatInstant(entry.at, locale) }}
          </span>
          <p v-if="entry.body" class="prm-event-body">{{ entry.body }}</p>
        </div>
      </li>
    </ol>

    <div v-if="hasMore" class="prm-more">
      <oc-button appearance="raw" :disabled="loading" @click="emit('more')">
        {{ loading ? $gettext('Loading…') : $gettext('Show older') }}
      </oc-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useGettext } from 'vue3-gettext'
import { formatInstant, formatInstantLong } from '../utils/prm-format'
import type { TimelineEntry } from '../types/prm'

defineProps<{
  entries: TimelineEntry[]
  hasMore: boolean
  loading?: boolean
}>()

const emit = defineEmits<{ more: [] }>()

const { $gettext, current: locale } = useGettext()

/**
 * The kind comes from the module as a free string, so an entry type added
 * later still renders with a neutral icon instead of an empty circle.
 */
function iconFor(kind: string): string {
  switch (kind) {
    case 'note':
      return 'sticky-note'
    case 'activity':
      return 'chat-3'
    case 'task':
      return 'task'
    case 'date':
      return 'calendar-event'
    case 'reminder':
      return 'alarm'
    case 'life_event':
      // A life event is a place in a history, which is also why the module
      // lets it carry a `place`. Both icons here are already used elsewhere in
      // this app, so neither can render as a blank square.
      return 'map-pin'
    case 'journal':
      return 'book-2'
    default:
      return 'circle'
  }
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'note':
      return $gettext('Note')
    case 'activity':
      return $gettext('Interaction')
    case 'task':
      return $gettext('Task')
    case 'date':
      return $gettext('Date')
    case 'reminder':
      return $gettext('Reminder')
    case 'life_event':
      return $gettext('Life event')
    case 'journal':
      return $gettext('Journal')
    default:
      return kind
  }
}
</script>

<style scoped>
.prm-track {
  list-style: none;
  margin: 0;
  padding: 0;
  position: relative;
}

/* The rail is drawn behind the dots so an entry reads as a point in time
   rather than as another row in a list. */
.prm-track::before {
  content: '';
  position: absolute;
  left: 0.85rem;
  top: 0.5rem;
  bottom: 0.5rem;
  width: 1px;
  background: var(--oc-role-outline-variant);
}

.prm-event {
  position: relative;
  display: flex;
  gap: 0.75rem;
  padding: 0.5rem 0;
}

.prm-event-dot {
  position: relative;
  z-index: 1;
  flex: 0 0 auto;
  width: 1.7rem;
  height: 1.7rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid var(--oc-role-outline-variant);
  background: var(--oc-role-surface);
  color: var(--oc-role-on-surface-variant);
}

.prm-event-dot--note {
  border-color: var(--oc-role-primary);
  color: var(--oc-role-primary);
}

.prm-event-dot--activity {
  border-color: var(--oc-color-swatch-success-default);
  color: var(--oc-color-swatch-success-default);
}

.prm-event-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.prm-event-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.5rem;
}

.prm-event-title {
  font-size: 0.9rem;
  word-break: break-word;
}

.prm-event-kind {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--oc-role-on-surface-variant);
}

.prm-event-when {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-event-body {
  margin: 0.3rem 0 0;
  font-size: 0.85rem;
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--oc-role-on-surface-variant);
}

.prm-more {
  margin-top: 0.75rem;
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}
</style>
