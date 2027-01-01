<template>
  <!-- Absent backend, or switched off by the user: the module ships disabled,
       so rendering nothing at all leaves the app a plain address book instead
       of showing a broken box. -->
  <section v-if="visible" class="prm-panel">
    <p v-if="prm.error.value" class="prm-panel-error" role="alert">
      {{ errorMessage }}
      <oc-button appearance="raw" @click="reload">{{ $gettext('Retry') }}</oc-button>
    </p>

    <!-- The three facts that used to be an "Overview" tab. They are what a
         glance at a contact is for, so they sit above every tab instead of
         being one of them. -->
    <dl class="prm-facts">
      <div class="prm-fact">
        <dt>{{ $gettext('Last interaction') }}</dt>
        <dd>{{ lastInteraction }}</dd>
      </div>
      <div class="prm-fact" :class="{ 'prm-fact--soon': nextIsSoon }">
        <dt>{{ $gettext('Next reminder') }}</dt>
        <dd>{{ nextReminder }}</dd>
      </div>
      <div class="prm-fact">
        <dt>{{ $gettext('Open tasks') }}</dt>
        <dd>{{ openTaskCount }}</dd>
      </div>
      <oc-spinner v-if="prm.loading.value" size="small" class="prm-panel-spinner" />
    </dl>

    <nav
      class="prm-tabs"
      role="tablist"
      :aria-label="$gettext('Relationship')"
      @keydown="onTabKeydown"
    >
      <button
        v-for="tab in tabs"
        :id="`prm-tab-${tab.id}`"
        :key="tab.id"
        type="button"
        role="tab"
        class="prm-tab"
        :class="{ 'prm-tab--active': active === tab.id }"
        :aria-selected="active === tab.id"
        :aria-controls="'prm-panel'"
        :tabindex="active === tab.id ? 0 : -1"
        @click="active = tab.id"
      >
        {{ tab.label }}
        <span v-if="tab.count" class="prm-tab-count">{{ tab.count }}</span>
      </button>
    </nav>

    <div
      id="prm-panel"
      class="prm-panel-body"
      role="tabpanel"
      :aria-labelledby="`prm-tab-${active}`"
      tabindex="0"
    >
      <template v-if="active === 'activity'">
        <PRMComposer
          :busy="prm.loading.value"
          @add-activity="prm.addActivity"
          @add-note="prm.addNote"
          @add-task="prm.addTask"
          @add-reminder="prm.addReminder"
        />
        <div class="prm-filters" role="group" :aria-label="$gettext('Show')">
          <button
            v-for="f in filters"
            :key="f.id"
            type="button"
            class="prm-filter"
            :class="{ 'prm-filter--active': filter === f.id }"
            :aria-pressed="filter === f.id"
            @click="filter = f.id"
          >
            {{ f.label }}
            <span v-if="f.count" class="prm-filter-count">{{ f.count }}</span>
          </button>
        </div>
        <PRMTimeline
          v-if="filter === 'all'"
          :entries="prm.timeline.value"
          :has-more="prm.hasMoreTimeline()"
          :loading="prm.timelineLoading.value"
          @more="prm.loadMoreTimeline()"
        />
        <PRMNotes
          v-else-if="filter === 'notes'"
          :notes="prm.notes.value"
          :busy="prm.loading.value"
          :save="prm.addNote"
          :update="prm.editNote"
          @remove="prm.removeNote"
        />
        <PRMActivities
          v-else-if="filter === 'activities'"
          :activities="prm.activities.value"
          :uid="uid"
          :contacts="contacts"
          :busy="prm.loading.value"
          :save="prm.addActivity"
          :update="prm.editActivity"
          @remove="prm.removeActivity"
        />
        <PRMTasks
          v-else
          :tasks="prm.tasks.value"
          :busy="prm.loading.value"
          @add="prm.addTask"
          @edit="prm.editTask"
          @remove="prm.removeTask"
          @toggle="prm.toggleTask"
        />
      </template>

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

      <PRMLifeEvents
        v-else-if="active === 'events'"
        :events="prm.lifeEvents.value"
        :types="prm.lifeEventTypes.value"
        :uid="uid"
        :contacts="contacts"
        :notice="removalNotice"
        :loading="prm.lifeEventsLoading.value"
        :loaded="prm.lifeEventsLoaded.value"
        :busy="prm.loading.value"
        :save="prm.addLifeEvent"
        :update="prm.editLifeEvent"
        @remove="removeLifeEvent"
      />

      <template v-else-if="active === 'pets'">
        <p v-if="prm.belongingsLoading.value && !prm.belongingsLoaded.value" class="prm-loading">
          {{ $gettext('Loading…') }}
        </p>
        <PRMPets
          v-else
          :pets="prm.pets.value"
          :species="prm.petSpecies.value"
          :busy="prm.loading.value"
          @add="prm.addPet"
          @edit="prm.editPet"
          @remove="prm.removePet"
        />
      </template>

      <template v-else-if="active === 'belongings'">
        <p v-if="prm.belongingsLoading.value && !prm.belongingsLoaded.value" class="prm-loading">
          {{ $gettext('Loading…') }}
        </p>
        <template v-else>
          <h3 class="prm-subhead prm-subhead--first">{{ $gettext('Gifts') }}</h3>
          <PRMGifts
            :gifts="prm.gifts.value"
            :busy="prm.loading.value"
            @add="prm.addGift"
            @edit="prm.editGift"
            @remove="prm.removeGift"
          />
          <h3 class="prm-subhead">{{ $gettext('Debts') }}</h3>
          <PRMDebts
            :debts="prm.debts.value"
            :balances="prm.debtBalances.value"
            :busy="prm.loading.value"
            @add="prm.addDebt"
            @edit="prm.editDebt"
            @remove="prm.removeDebt"
            @toggle="prm.toggleDebt"
          />
        </template>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useGettext } from 'vue3-gettext'
import { prmMessage } from '../utils/prm-error'
import { usePRM } from '../composables/usePRM'
import { useCRM, type CRMModule } from '../composables/useCRM'
import { daysUntil, formatInstant } from '../utils/prm-format'
import PRMActivities from './PRMActivities.vue'
import PRMComposer from './PRMComposer.vue'
import PRMDebts from './PRMDebts.vue'
import PRMGifts from './PRMGifts.vue'
import PRMPets from './PRMPets.vue'
import PRMDates from './PRMDates.vue'
import PRMNotes from './PRMNotes.vue'
import PRMFamilyTree from './PRMFamilyTree.vue'
import PRMLifeEvents from './PRMLifeEvents.vue'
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

const { $gettext, $ngettext, current: locale } = useGettext()
const prm = usePRM()

// Computed, not stored: switching language has to change the sentence, which
// it cannot do if the composable wrote one when the request failed.
const errorMessage = computed(() => prmMessage(prm.error.value, $gettext))

const crm = useCRM()

/** Not known to be absent, and not switched off by the user. */
const visible = computed(() => prm.available.value !== false && crm.userEnabled.value)

/**
 * Six tabs instead of nine. Overview, timeline, notes, interactions and tasks
 * were five views of one stream: they are now one tab with a single composer
 * on top and a filter underneath, and the overview's facts sit above the tabs.
 * Pets left the belongings tab because people look for them by name, not as
 * possessions; gifts and debts stay together because they are read together.
 */
type TabId = 'activity' | 'dates' | 'relationships' | 'events' | 'pets' | 'belongings'
type FilterId = 'all' | 'notes' | 'activities' | 'tasks'
const active = ref<TabId>('activity')
const filter = ref<FilterId>('all')
const prefill = ref<ReminderPrefill | null>(null)

/**
 * What the last deletion of a life event actually did, in the server's words.
 *
 * A life event is a shared row, so deleting it from here deletes it from every
 * participant. The dialog says so before asking; this says what happened after,
 * with the participant list the server answered with rather than the copy on
 * screen, which may be minutes old.
 */
const removalNotice = ref('')

async function removeLifeEvent(id: number): Promise<void> {
  removalNotice.value = ''
  const people = await prm.removeLifeEvent(id)
  if (!people) return
  const others = people.filter((p) => p.contact !== props.uid)
  removalNotice.value = others.length
    ? $ngettext(
        'The event was removed from 1 other contact as well.',
        'The event was removed from %{n} other contacts as well.',
        others.length,
        { n: others.length }
      )
    : $gettext('The event was removed.')
}

const openTaskCount = computed(() => prm.tasks.value.filter((t) => !t.completed_at).length)

/** The tabs a user switched off in the settings, by the module they show. */
const TAB_MODULE: Partial<Record<TabId, CRMModule>> = {
  relationships: 'relationships',
  events: 'events',
  pets: 'pets',
  belongings: 'belongings'
}

const tabs = computed<Array<{ id: TabId; label: string; count: number }>>(() =>
  [
    { id: 'activity' as TabId, label: $gettext('Activity'), count: 0 },
    { id: 'dates' as TabId, label: $gettext('Dates and reminders'), count: prm.dates.value.length },
    {
      id: 'relationships' as TabId,
      label: $gettext('Relationships'),
      count: prm.relationships.value.length
    },
    { id: 'events' as TabId, label: $gettext('Life events'), count: lifeEventCount.value },
    { id: 'pets' as TabId, label: $gettext('Pets'), count: petCount.value },
    {
      // The badge counts what is pending, open ideas and open debts, rather
      // than every row: a gift already given is history and needs no chasing.
      id: 'belongings' as TabId,
      label: $gettext('Gifts and debts'),
      count: belongingsCount.value
    }
  ].filter((t) => {
    const module = TAB_MODULE[t.id]
    return !module || crm.modules.value[module]
  })
)

const filters = computed<Array<{ id: FilterId; label: string; count: number }>>(() => [
  { id: 'all', label: $gettext('Everything'), count: 0 },
  { id: 'activities', label: $gettext('Interactions'), count: prm.activities.value.length },
  { id: 'notes', label: $gettext('Notes'), count: prm.notes.value.length },
  { id: 'tasks', label: $gettext('Tasks'), count: openTaskCount.value }
])

/**
 * How many events this contact was at: from the summary before the tab has
 * ever been opened, from the loaded list afterwards, the same two sources the
 * belongings badge uses. A shared event counts once here and once on the page
 * of every other participant, because it happened to all of them.
 */
const lifeEventCount = computed(() =>
  prm.lifeEventsLoaded.value ? prm.lifeEvents.value.length : (prm.summary.value?.life_events ?? 0)
)

/**
 * Arrow keys walk the tabs with automatic activation, as the WAI-ARIA
 * Authoring Practices prescribe: the selection moves with the focus, so the
 * panel follows without a second action. Home and End jump to the ends. Mouse
 * users click a tab exactly as before.
 */
function activate(tab: TabId) {
  active.value = tab
  document.getElementById(`prm-tab-${tab}`)?.focus()
}

function onTabKeydown(event: KeyboardEvent) {
  const ids = tabs.value.map((t) => t.id)
  const at = ids.indexOf(active.value)
  let next: number | undefined
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    next = (at + 1) % ids.length
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    next = (at - 1 + ids.length) % ids.length
  } else if (event.key === 'Home') {
    next = 0
  } else if (event.key === 'End') {
    next = ids.length - 1
  }
  if (next === undefined) return
  event.preventDefault()
  activate(ids[next])
}

/**
 * What is pending in gifts and debts: read from the summary while the lists
 * have never been loaded, and from the lists once they have. The summary
 * arrives with the contact anyway, so the badge costs nothing before the first
 * visit, and switching source keeps it honest after a gift is added.
 */
const belongingsCount = computed(() => {
  if (prm.belongingsLoaded.value) {
    return (
      prm.gifts.value.filter((g) => g.status === 'idea').length +
      prm.debts.value.filter((d) => d.status !== 'settled').length
    )
  }
  const s = prm.summary.value
  if (!s) return 0
  return (s.gift_ideas ?? 0) + (s.open_debts ?? 0)
})

/** Pets, from the same two sources. */
const petCount = computed(() =>
  prm.belongingsLoaded.value ? prm.pets.value.length : (prm.summary.value?.pets ?? 0)
)

// A tab switched off while open falls back to the activity.
watch(tabs, (list) => {
  if (!list.some((t) => t.id === active.value)) active.value = 'activity'
})

/**
 * The catalogue and the graph are only fetched when the tab is first opened.
 * Loading them with the contact would mean two requests per contact for a view
 * most visits never reach.
 */
function loadTab(tab: TabId) {
  if (tab === 'belongings' || tab === 'pets') {
    if (tab === 'pets') void prm.ensurePetSpecies()
    // Only on the first visit for this contact: every mutation reloads the
    // lists already, so refetching on each tab switch would be four requests
    // for data that is on screen.
    if (!prm.belongingsLoaded.value) void prm.loadBelongings()
    return
  }
  if (tab === 'events') {
    void prm.ensureLifeEventTypes()
    if (!prm.lifeEventsLoaded.value) void prm.loadLifeEvents()
    return
  }
  if (tab !== 'relationships') return
  void prm.ensureRelationshipTypes()
  if (!prm.graph.value) void prm.loadGraph()
}

watch(active, loadTab)

const lastInteraction = computed(() => {
  const at = prm.summary.value?.last_activity_at
  return at ? formatInstant(at, locale) : $gettext('never')
})

/** The next reminder is within a week: worth a second look. */
const nextIsSoon = computed(() => {
  const at = prm.summary.value?.next_reminder_at
  return !!at && daysUntil(at, Math.floor(Date.now() / 1000)) <= 7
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
// The open tab stays open, so what it loads on demand is asked for again.
watch(
  () => [props.uid, props.href],
  () => {
    reload()
    loadTab(active.value)
  }
)
</script>

<style scoped>
.prm-panel {
  min-width: 0;
}

.prm-panel-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 0.75rem;
  font-size: 0.85rem;
  color: var(--oc-role-error);
}

/* Three tiles in a row, wrapping on a narrow screen. */
.prm-facts {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 0.6rem;
  margin: 0 0 1rem;
}

.prm-fact {
  flex: 1 1 10rem;
  padding: 0.6rem 0.85rem;
  border-radius: 0.6rem;
  background: var(--oc-role-surface-container-high);
}

.prm-fact--soon {
  box-shadow: inset 0 0 0 1px var(--oc-role-secondary);
}

.prm-fact dt {
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--oc-role-on-surface-variant);
}

.prm-fact dd {
  margin: 0.2rem 0 0;
  font-size: 0.95rem;
  font-weight: 600;
}

.prm-panel-spinner {
  align-self: center;
}

.prm-tabs {
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  margin-bottom: 1rem;
}

.prm-tab {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  white-space: nowrap;
  background: none;
  border: none;
  border-bottom: 3px solid transparent;
  padding: 0.6rem 0.8rem;
  cursor: pointer;
  font-size: 0.9rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-tab--active {
  color: var(--oc-role-on-surface);
  border-bottom-color: var(--oc-role-primary);
  font-weight: 700;
}

.prm-tab-count,
.prm-filter-count {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.05rem 0.4rem;
  border-radius: 999px;
  background: var(--oc-role-surface-container-high);
}

.prm-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.9rem;
}

.prm-filter {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
  border: 1px solid var(--oc-role-outline-variant);
  background: var(--oc-role-surface);
  color: var(--oc-role-on-surface);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.prm-filter--active {
  background: var(--oc-role-on-surface);
  border-color: var(--oc-role-on-surface);
  color: var(--oc-role-surface);
}

.prm-filter--active .prm-filter-count {
  background: transparent;
}

.prm-loading {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-subhead {
  margin: 1.5rem 0 0.75rem;
  font-size: 0.85rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--oc-role-on-surface-variant);
}

.prm-subhead--first {
  margin-top: 0;
}
</style>
