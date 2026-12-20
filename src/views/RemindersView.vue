<template>
  <CRMPage
    v-model:book="book"
    :title="$gettext('Reminders')"
    :subtitle="
      $gettext(
        'Birthdays, anniversaries and reminders of every contact, for the next twelve months.'
      )
    "
    :books="books"
    :loading="loading"
    :unavailable="unavailable"
    :error="error"
  >
    <div class="rem-columns">
      <div class="rem-main">
        <div class="rem-filters" role="group" :aria-label="$gettext('Show')">
          <button
            v-for="f in filters"
            :key="f.id"
            type="button"
            class="rem-filter"
            :class="{ 'rem-filter--active': filter === f.id }"
            :aria-pressed="filter === f.id"
            @click="filter = f.id"
          >
            {{ f.label }}
          </button>
          <span class="rem-count">{{
            $ngettext('%{n} reminder', '%{n} reminders', shownCount, { n: String(shownCount) })
          }}</span>
        </div>

        <p v-if="!groups.length" class="rem-empty">{{ $gettext('No reminders to show.') }}</p>

        <section v-for="g in groups" :key="g.bucket" class="rem-group">
          <h2 class="rem-group-title" :class="{ 'rem-group-title--late': g.bucket === 'overdue' }">
            {{ bucketLabel(g.bucket) }} <span class="rem-muted">· {{ g.items.length }}</span>
          </h2>
          <ul class="rem-list">
            <li
              v-for="{ reminder, days } in g.items"
              :key="reminder.id"
              class="rem-item"
              :class="{ 'rem-item--late': days < 0 }"
            >
              <span class="rem-cal" aria-hidden="true">
                <span class="rem-cal-mon">{{ monthShort(reminder) }}</span>
                <span class="rem-cal-day">{{ dayOf(reminder) }}</span>
              </span>
              <div class="rem-item-main">
                <p class="rem-item-title">{{ reminder.label }}</p>
                <div class="rem-item-meta">
                  <ContactChip
                    :name="nameOf(reminder.contact)"
                    @open="openContact(reminder.contact)"
                  />
                  <span class="rem-freq">{{
                    frequencyLabel(reminder.frequency, reminder.recur_every, $gettext, $ngettext)
                  }}</span>
                </div>
              </div>
              <span class="rem-when" :class="{ 'rem-when--soon': days <= 7 }">{{
                countdownLabel(days, $gettext, $ngettext)
              }}</span>
              <oc-button appearance="outline" :disabled="busy" @click="dismiss(reminder.id)">
                {{ reminder.frequency === 'once' ? $gettext('Done') : $gettext('Done, next one') }}
              </oc-button>
            </li>
          </ul>
        </section>
      </div>

      <aside class="rem-aside">
        <form class="rem-form" @submit.prevent="create">
          <h2 class="rem-form-title">{{ $gettext('New reminder') }}</h2>
          <label class="rem-field">
            {{ $gettext('Contact') }}
            <select v-model="form.contact" class="oc-text-input" required>
              <option value="" disabled>{{ $gettext('Choose a contact') }}</option>
              <option v-for="c in peopleList" :key="c.uid" :value="c.uid">
                {{ c.displayName }}
              </option>
            </select>
          </label>
          <label class="rem-field">
            {{ $gettext('What') }}
            <input
              v-model="form.label"
              type="text"
              class="oc-text-input"
              :placeholder="$gettext('Call to congratulate them')"
            />
          </label>
          <label class="rem-field">
            {{ $gettext('First date') }}
            <input v-model="form.date" type="date" class="oc-text-input" />
          </label>
          <div class="rem-field-row">
            <label class="rem-field rem-grow">
              {{ $gettext('Repeat') }}
              <select v-model="form.frequency" class="oc-text-input">
                <option value="once">{{ $gettext('Does not repeat') }}</option>
                <option value="daily">{{ $gettext('Daily') }}</option>
                <option value="weekly">{{ $gettext('Weekly') }}</option>
                <option value="monthly">{{ $gettext('Monthly') }}</option>
                <option value="yearly">{{ $gettext('Yearly') }}</option>
              </select>
            </label>
            <label v-if="form.frequency !== 'once'" class="rem-field rem-every">
              {{ $gettext('Every') }}
              <input v-model.number="form.every" type="number" min="1" class="oc-text-input" />
            </label>
          </div>
          <oc-button type="submit" appearance="filled" :disabled="!canCreate || busy">
            {{ $gettext('Create reminder') }}
          </oc-button>
          <p class="rem-help">
            {{
              $gettext(
                'Marking a repeating reminder as done moves it to its next date; a one-off one leaves the list.'
              )
            }}
          </p>
        </form>
      </aside>
    </div>
  </CRMPage>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import CRMPage from '../components/CRMPage.vue'
import ContactChip from '../components/ContactChip.vue'
import { useCRM } from '../composables/useCRM'
import { useCRMBook } from '../composables/useCRMBook'
import {
  countdownLabel,
  frequencyLabel,
  groupReminders,
  type ReminderBucket
} from '../utils/crm-feed'
import { parseCivilInput, todayInput } from '../utils/prm-format'
import type { Frequency, PRMReminder } from '../types/prm'
import { APP_ID } from '../config'

/**
 * Every pending reminder of the address book in one list, grouped by how soon
 * it is. The contact page still owns editing; this page is for seeing what is
 * coming and ticking it off.
 */

const { $gettext, $ngettext, current: locale } = useGettext()
const router = useRouter()
const crm = useCRM()
const { book, books, peopleList, nameOf, ready, call } = useCRMBook()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const reminders = ref<PRMReminder[]>([])

type Filter = 'all' | 'repeating' | 'once'
const filter = ref<Filter>('all')
const filters = computed<Array<{ id: Filter; label: string }>>(() => [
  { id: 'all', label: $gettext('Everything') },
  { id: 'repeating', label: $gettext('Repeating') },
  { id: 'once', label: $gettext('One-off') }
])

const unavailable = computed(() => crm.available.value === false || !crm.userEnabled.value)
const now = () => Math.floor(Date.now() / 1000)

const shown = computed(() =>
  reminders.value.filter((r) =>
    filter.value === 'all'
      ? true
      : filter.value === 'once'
        ? r.frequency === 'once'
        : r.frequency !== 'once'
  )
)
const groups = computed(() => groupReminders(shown.value, now()))
const shownCount = computed(() => groups.value.reduce((n, g) => n + g.items.length, 0))

function bucketLabel(bucket: ReminderBucket): string {
  switch (bucket) {
    case 'overdue':
      return $gettext('Overdue')
    case 'week':
      return $gettext('Next 7 days')
    case 'month':
      return $gettext('Next 30 days')
    default:
      return $gettext('Later')
  }
}

function occurrence(r: PRMReminder): Date {
  return new Date((r.next_at ?? 0) * 1000)
}

function monthShort(r: PRMReminder): string {
  return occurrence(r).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' })
}

function dayOf(r: PRMReminder): string {
  return String(occurrence(r).getUTCDate())
}

async function load(): Promise<void> {
  if (!book.value || unavailable.value) {
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  try {
    reminders.value = await call((api) =>
      api.upcomingReminders(book.value, {
        from: now() - 60 * 86400,
        until: now() + 366 * 86400,
        limit: 500
      })
    )
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

async function dismiss(id: number): Promise<void> {
  busy.value = true
  try {
    await call((api) => api.dismissReminder(id))
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

const form = reactive({
  contact: '',
  label: '',
  date: todayInput(),
  frequency: 'yearly' as Frequency,
  every: 1
})

const canCreate = computed(
  () => !!form.contact && !!form.label.trim() && parseCivilInput(form.date) !== null
)

async function create(): Promise<void> {
  const parts = parseCivilInput(form.date)
  if (!parts || !canCreate.value) return
  busy.value = true
  try {
    await call((api) =>
      api.createReminder(book.value, form.contact, {
        label: form.label.trim(),
        frequency: form.frequency,
        recur_every: form.frequency === 'once' ? 1 : Math.max(1, form.every || 1),
        year: parts.year,
        month: parts.month,
        day: parts.day
      })
    )
    form.label = ''
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

function openContact(uid: string) {
  void router.push({ path: `/${APP_ID}/contact/${encodeURIComponent(uid)}` })
}

watch(book, (next, prev) => {
  if (prev && next !== prev) void load()
})

onMounted(async () => {
  await ready()
  await load()
})
</script>

<style scoped>
.rem-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem);
  gap: 2rem;
  align-items: start;
}

@media (max-width: 960px) {
  .rem-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.rem-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0.5rem;
}

.rem-filter {
  padding: 0.3rem 0.8rem;
  border-radius: 999px;
  border: 1px solid var(--oc-color-border);
  background: var(--oc-color-background-default);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  color: var(--oc-color-text-default);
}

.rem-filter--active {
  background: var(--oc-color-text-default);
  border-color: var(--oc-color-text-default);
  color: var(--oc-color-background-default);
}

.rem-count {
  margin-left: auto;
  font-size: 0.85rem;
  color: var(--oc-color-text-muted);
}

.rem-empty {
  color: var(--oc-color-text-muted);
}

.rem-group-title {
  margin: 1rem 0 0.5rem;
  font-size: 0.95rem;
  font-weight: 700;
}

.rem-group-title--late {
  color: var(--oc-color-swatch-danger-default);
}

.rem-muted {
  font-weight: 500;
  color: var(--oc-color-text-muted);
}

.rem-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.rem-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.9rem;
  padding: 0.7rem 0.9rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.75rem;
}

.rem-item--late {
  border-color: var(--oc-color-swatch-danger-default);
}

.rem-cal {
  width: 3rem;
  flex: none;
  text-align: center;
  padding: 0.3rem 0;
  border-radius: 0.6rem;
  background: var(--oc-color-background-highlight);
}

.rem-cal-mon {
  display: block;
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--oc-color-swatch-danger-default);
}

.rem-cal-day {
  display: block;
  font-size: 1.15rem;
  font-weight: 700;
}

.rem-item-main {
  flex: 1 1 14rem;
  min-width: 0;
}

.rem-item-title {
  margin: 0;
  font-weight: 600;
}

.rem-item-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.35rem;
}

.rem-freq {
  font-size: 0.78rem;
  font-weight: 600;
  padding: 0.15rem 0.5rem;
  border-radius: 0.35rem;
  background: var(--oc-color-background-highlight);
}

.rem-when {
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--oc-color-text-muted);
  white-space: nowrap;
}

.rem-when--soon {
  color: var(--oc-color-text-default);
}

.rem-form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
  border: 1px solid var(--oc-color-border);
  border-radius: 0.75rem;
}

.rem-form-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
}

.rem-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.82rem;
  font-weight: 600;
}

.rem-field-row {
  display: flex;
  gap: 0.5rem;
}

.rem-grow {
  flex: 1;
}

.rem-every {
  width: 5.5rem;
}

.rem-help {
  margin: 0;
  font-size: 0.8rem;
  color: var(--oc-color-text-muted);
}
</style>
