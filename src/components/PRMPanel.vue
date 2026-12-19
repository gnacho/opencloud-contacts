<template>
  <!-- Absent backend: the module ships disabled, so rendering nothing at all
       leaves the app a plain address book instead of showing a broken box. -->
  <section v-if="prm.available.value !== false" class="prm-panel">
    <header class="prm-panel-head">
      <h2 class="prm-panel-title">
        <oc-icon name="heart-pulse" size="small" />
        {{ $gettext('Relationship') }}
      </h2>
      <oc-spinner v-if="prm.loading.value" size="small" />
    </header>

    <p v-if="prm.error.value" class="prm-panel-error" role="alert">
      {{ prm.error.value }}
      <oc-button appearance="raw" @click="reload">{{ $gettext('Retry') }}</oc-button>
    </p>

    <nav class="prm-tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="prm-tab"
        :class="{ 'prm-tab--active': active === tab.id }"
        :aria-selected="active === tab.id"
        @click="active = tab.id"
      >
        {{ tab.label }}
        <span v-if="tab.count" class="prm-tab-count">{{ tab.count }}</span>
      </button>
    </nav>

    <div class="prm-panel-body" role="tabpanel">
      <template v-if="active === 'overview'">
        <dl class="prm-facts">
          <div class="prm-fact">
            <dt>{{ $gettext('Last interaction') }}</dt>
            <dd>{{ lastInteraction }}</dd>
          </div>
          <div class="prm-fact">
            <dt>{{ $gettext('Next reminder') }}</dt>
            <dd>{{ nextReminder }}</dd>
          </div>
          <div class="prm-fact">
            <dt>{{ $gettext('Open tasks') }}</dt>
            <dd>{{ openTaskCount }}</dd>
          </div>
        </dl>
        <PRMTimeline :entries="recent" :has-more="false" @more="prm.loadMoreTimeline()" />
      </template>

      <PRMTimeline
        v-else-if="active === 'timeline'"
        :entries="prm.timeline.value"
        :has-more="prm.hasMoreTimeline()"
        :loading="prm.timelineLoading.value"
        @more="prm.loadMoreTimeline()"
      />

      <PRMNotes
        v-else-if="active === 'notes'"
        :notes="prm.notes.value"
        :busy="prm.loading.value"
        @add="prm.addNote"
        @edit="prm.editNote"
        @remove="prm.removeNote"
      />

      <PRMActivities
        v-else-if="active === 'activities'"
        :activities="prm.activities.value"
        :busy="prm.loading.value"
        @add="prm.addActivity"
        @edit="prm.editActivity"
        @remove="prm.removeActivity"
      />

      <template v-else-if="active === 'dates'">
        <PRMDates
          :dates="prm.dates.value"
          :birthday="birthday"
          :busy="prm.loading.value"
          @add="prm.addDate"
          @edit="prm.editDate"
          @remove="prm.removeDate"
          @remind="seedReminder"
        />
        <h3 class="prm-subhead">{{ $gettext('Reminders') }}</h3>
        <PRMReminders
          :reminders="prm.reminders.value"
          :prefill="prefill"
          :busy="prm.loading.value"
          @add="prm.addReminder"
          @edit="prm.editReminder"
          @remove="prm.removeReminder"
          @dismiss="prm.dismissReminder"
        />
      </template>

      <template v-else-if="active === 'relationships'">
        <PRMRelationships
          :relationships="prm.relationships.value"
          :types="prm.relationshipTypes.value"
          :contacts="contacts"
          :uid="uid"
          :busy="prm.loading.value"
          @add="prm.addRelationship"
          @edit="prm.editRelationship"
          @remove="prm.removeRelationship"
          @navigate="(target: string) => emit('navigate', target)"
        />
        <h3 class="prm-subhead">{{ $gettext('Family tree') }}</h3>
        <PRMFamilyTree
          :graph="prm.graph.value"
          :contacts="contacts"
          :loading="prm.graphLoading.value"
          @reload="(depth: number) => prm.loadGraph(depth)"
          @navigate="(target: string) => emit('navigate', target)"
        />
      </template>

      <PRMTasks
        v-else-if="active === 'tasks'"
        :tasks="prm.tasks.value"
        :busy="prm.loading.value"
        @add="prm.addTask"
        @edit="prm.editTask"
        @remove="prm.removeTask"
        @toggle="prm.toggleTask"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useGettext } from 'vue3-gettext'
import { usePRM } from '../composables/usePRM'
import { formatInstant } from '../utils/prm-format'
import PRMActivities from './PRMActivities.vue'
import PRMDates from './PRMDates.vue'
import PRMNotes from './PRMNotes.vue'
import PRMFamilyTree from './PRMFamilyTree.vue'
import PRMRelationships from './PRMRelationships.vue'
import PRMReminders from './PRMReminders.vue'
import PRMTasks from './PRMTasks.vue'
import PRMTimeline from './PRMTimeline.vue'
import type { PRMDate, ReminderPrefill } from '../types/prm'

const props = withDefaults(
  defineProps<{
    /** vCard UID of the contact the state belongs to. */
    uid: string
    /** CardDAV URL of the vCard; the address book is derived from it. */
    href?: string
    /** Raw vCard BDAY, offered as a shortcut in the dates tab. */
    birthday?: string
    /**
     * Contacts of this address book, used to turn the UIDs the module stores
     * into names and to offer the relationship picker. The module keeps no
     * names of its own: identity stays in CardDAV.
     */
    contacts?: Array<{ uid: string; displayName: string }>
  }>(),
  // href and birthday keep their absent value on purpose: an empty string
  // would be a vCard with a blank birthday rather than one without.
  { href: undefined, birthday: undefined, contacts: () => [] }
)

const emit = defineEmits<{
  /** A related contact was clicked; the view owns the routing. */
  navigate: [uid: string]
}>()

const contacts = computed(() => props.contacts)

const { $gettext, current: locale } = useGettext()
const prm = usePRM()

type TabId = 'overview' | 'timeline' | 'notes' | 'activities' | 'dates' | 'tasks' | 'relationships'
const active = ref<TabId>('overview')
const prefill = ref<ReminderPrefill | null>(null)

const openTaskCount = computed(() => prm.tasks.value.filter((t) => !t.completed_at).length)

const tabs = computed<Array<{ id: TabId; label: string; count: number }>>(() => [
  { id: 'overview', label: $gettext('Overview'), count: 0 },
  { id: 'timeline', label: $gettext('Timeline'), count: 0 },
  { id: 'notes', label: $gettext('Notes'), count: prm.notes.value.length },
  { id: 'activities', label: $gettext('Interactions'), count: prm.activities.value.length },
  { id: 'dates', label: $gettext('Dates'), count: prm.dates.value.length },
  { id: 'tasks', label: $gettext('Tasks'), count: openTaskCount.value },
  {
    id: 'relationships',
    label: $gettext('Relationships'),
    count: prm.relationships.value.length
  }
])

/**
 * The catalogue and the graph are only fetched when the tab is first opened.
 * Loading them with the contact would mean two requests per contact for a view
 * most visits never reach.
 */
watch(active, (tab) => {
  if (tab !== 'relationships') return
  void prm.ensureRelationshipTypes()
  if (!prm.graph.value) void prm.loadGraph()
})

/** The first few timeline rows, as the overview is a glance, not a log. */
const recent = computed(() => prm.timeline.value.slice(0, 5))

const lastInteraction = computed(() => {
  const at = prm.summary.value?.last_activity_at
  return at ? formatInstant(at, locale) : $gettext('never')
})

const nextReminder = computed(() => {
  const at = prm.summary.value?.next_reminder_at
  return at ? formatInstant(at, locale) : $gettext('none')
})

/** Open the reminder form seeded from an important date. */
function seedReminder(date: PRMDate) {
  prefill.value = {
    label: date.label,
    year: date.year,
    month: date.month,
    day: date.day,
    dateId: date.id
  }
}

function reload() {
  void prm.load(props.href, props.uid)
}

onMounted(reload)

// The detail view keeps the component alive while navigating between
// contacts, so the state has to follow the contact in view.
watch(() => [props.uid, props.href], reload)
</script>

<style scoped>
.prm-panel {
  margin-top: 1.5rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.5rem;
  padding: 1rem 1.25rem 1.25rem;
  background: var(--oc-color-background-default);
}

.prm-panel-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.prm-panel-title {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}

.prm-panel-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 0.75rem;
  font-size: 0.85rem;
  color: var(--oc-color-swatch-danger-default);
}

.prm-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  border-bottom: 1px solid var(--oc-color-border);
  margin-bottom: 1rem;
}

.prm-tab {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
}

.prm-tab--active {
  color: var(--oc-color-text-default);
  border-bottom-color: var(--oc-color-swatch-brand-default);
  font-weight: 600;
}

.prm-tab-count {
  font-size: 0.7rem;
  padding: 0.05rem 0.35rem;
  border-radius: 999px;
  background: var(--oc-color-background-highlight);
}

.prm-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 1.5rem;
  margin: 0 0 1.25rem;
}

.prm-fact dt {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--oc-color-text-muted);
}

.prm-fact dd {
  margin: 0.15rem 0 0;
  font-size: 0.9rem;
}

.prm-subhead {
  margin: 1.5rem 0 0.75rem;
  font-size: 0.85rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--oc-color-text-muted);
}
</style>
