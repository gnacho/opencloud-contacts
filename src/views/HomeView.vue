<template>
  <CRMPage
    v-model:book="book"
    :title="bookName || $gettext('Dashboard')"
    :books="books"
    :loading="loading"
    :unavailable="unavailable"
    :error="error"
  >
    <template #actions>
      <oc-button appearance="outline" @click="goList">
        <oc-icon name="contacts-book" size="small" />{{ $gettext('All contacts') }}
      </oc-button>
    </template>

    <!-- One line of counts, each a way into the page that holds them. -->
    <div class="home-stats">
      <button type="button" class="home-stat" @click="goList">
        {{
          $ngettext('%{n} contact', '%{n} contacts', peopleList.length, {
            n: String(peopleList.length)
          })
        }}
      </button>
      <button type="button" class="home-stat" @click="goReminders">
        {{
          $ngettext('%{n} reminder this week', '%{n} reminders this week', remindersThisWeek, {
            n: String(remindersThisWeek)
          })
        }}
      </button>
      <span class="home-stat">
        {{
          $ngettext('%{n} open task', '%{n} open tasks', tasks.length, { n: String(tasks.length) })
        }}
      </span>
      <span class="home-stat">
        {{
          $ngettext('%{n} life event this year', '%{n} life events this year', eventsThisYear, {
            n: String(eventsThisYear)
          })
        }}
      </span>
    </div>

    <div class="home-columns">
      <div class="home-main">
        <div class="home-tabs" role="tablist" :aria-label="$gettext('Dashboard')">
          <button
            type="button"
            role="tab"
            class="home-tab"
            :class="{ 'home-tab--active': tab === 'timeline' }"
            :aria-selected="tab === 'timeline'"
            @click="tab = 'timeline'"
          >
            {{ $gettext('Your timeline') }} <span class="home-tab-count">{{ feedCount }}</span>
          </button>
          <button
            type="button"
            role="tab"
            class="home-tab"
            :class="{ 'home-tab--active': tab === 'attention' }"
            :aria-selected="tab === 'attention'"
            @click="tab = 'attention'"
          >
            {{ $gettext('Needs your attention') }}
            <span class="home-tab-count">{{ attention.length }}</span>
          </button>
        </div>

        <!-- Timeline: life events and journal entries, by year -->
        <div v-if="tab === 'timeline'" class="home-feed" role="tabpanel">
          <p v-if="!feed.length" class="home-empty">
            {{
              $gettext(
                'Nothing recorded yet. Life events and journal entries of this address book show up here.'
              )
            }}
          </p>
          <section v-for="group in feed" :key="group.year" class="home-year">
            <h2 class="home-year-title">
              {{ group.year }}
              <span class="home-year-count">{{
                $ngettext('%{n} entry', '%{n} entries', group.items.length, {
                  n: String(group.items.length)
                })
              }}</span>
            </h2>
            <ol class="home-items">
              <li v-for="item in group.items" :key="item.key" class="home-item">
                <span class="home-dot" :class="`home-dot--${item.kind}`" aria-hidden="true" />
                <div class="home-item-main">
                  <template v-if="item.kind === 'event'">
                    <p class="home-item-title">
                      <strong>{{
                        item.event.title || eventTypeLabel(item.event.type, $gettext)
                      }}</strong>
                      <span class="home-muted">
                        ·
                        {{
                          formatEventDate(
                            item.event.date.year,
                            item.event.date.month,
                            item.event.date.day,
                            locale
                          )
                        }}</span
                      >
                    </p>
                    <p v-if="item.event.place" class="home-muted">{{ item.event.place }}</p>
                    <p v-if="item.event.description" class="home-muted">
                      {{ item.event.description }}
                    </p>
                    <div v-if="item.event.participants.length" class="home-with">
                      <span class="home-muted">{{ $gettext('With') }}</span>
                      <template v-for="(p, i) in item.event.participants" :key="i">
                        <ContactChip
                          v-if="p.contact"
                          :name="nameOf(p.contact)"
                          @open="openContact(p.contact)"
                        />
                        <span v-else class="home-plain-name">{{ p.name }}</span>
                      </template>
                    </div>
                  </template>
                  <template v-else>
                    <p class="home-item-title">
                      <strong>{{ item.entry.title || $gettext('Journal entry') }}</strong>
                      <span class="home-muted">
                        ·
                        {{
                          formatEventDate(
                            item.entry.date.year,
                            item.entry.date.month,
                            item.entry.date.day,
                            locale
                          )
                        }}
                        <template v-if="item.entry.mood">
                          · {{ moodLabel(item.entry.mood, $gettext) }}</template
                        ></span
                      >
                    </p>
                    <p v-if="item.entry.body" class="home-muted home-clamp">
                      {{ item.entry.body }}
                    </p>
                    <div v-if="item.entry.mentions.length" class="home-with">
                      <span class="home-muted">{{ $gettext('With') }}</span>
                      <ContactChip
                        v-for="uid in item.entry.mentions"
                        :key="uid"
                        :name="nameOf(uid)"
                        @open="openContact(uid)"
                      />
                    </div>
                  </template>
                </div>
              </li>
            </ol>
          </section>
        </div>

        <!-- Needs your attention -->
        <ul v-else class="home-attention" role="tabpanel">
          <li v-if="!attention.length" class="home-empty">
            {{ $gettext('Nothing needs your attention right now.') }}
          </li>
          <li v-for="(a, i) in attention" :key="i" class="home-att">
            <span class="home-tag" :class="`home-tag--${a.kind}`">{{ tagLabel(a.kind) }}</span>
            <div class="home-att-main">
              <p class="home-att-title">{{ attentionTitle(a) }}</p>
              <p class="home-muted">{{ attentionHint(a) }}</p>
            </div>
            <ContactChip
              :name="nameOf(attentionContact(a))"
              @open="openContact(attentionContact(a))"
            />
            <oc-button
              v-if="a.kind === 'reminder'"
              appearance="outline"
              :disabled="busy"
              @click="dismiss(a.reminder.id)"
            >
              {{ $gettext('Done') }}
            </oc-button>
            <oc-button
              v-else-if="a.kind === 'task'"
              appearance="outline"
              :disabled="busy"
              @click="complete(a.task)"
            >
              {{ $gettext('Complete') }}
            </oc-button>
            <oc-button v-else appearance="outline" @click="openContact(a.contact)">
              {{ $gettext('Open') }}
            </oc-button>
          </li>
        </ul>
      </div>

      <aside class="home-rail">
        <h2 class="home-rail-title">{{ $gettext('Coming up') }}</h2>
        <div class="home-card">
          <p v-if="!upcoming.length" class="home-empty home-pad">
            {{ $gettext('Nothing planned.') }}
          </p>
          <button
            v-for="r in upcoming"
            :key="r.reminder.id"
            type="button"
            class="home-row"
            @click="openContact(r.reminder.contact)"
          >
            <span class="home-row-main">
              <span class="home-row-title">{{ r.reminder.label }}</span>
              <span class="home-muted">{{ nameOf(r.reminder.contact) }}</span>
            </span>
            <span class="home-row-when">{{ countdownLabel(r.days, $gettext, $ngettext) }}</span>
          </button>
        </div>

        <h2 class="home-rail-title">{{ $gettext('Recently viewed') }}</h2>
        <div class="home-card">
          <p v-if="!recentPeople.length" class="home-empty home-pad">
            {{ $gettext('Contacts you open show up here.') }}
          </p>
          <button
            v-for="c in recentPeople"
            :key="c.uid"
            type="button"
            class="home-row"
            @click="openContact(c.uid)"
          >
            <span
              class="home-row-avatar"
              :style="{ backgroundColor: avatarColor(c.displayName) }"
              >{{ nameInitials(c.displayName) }}</span
            >
            <span class="home-row-title">{{ c.displayName }}</span>
          </button>
        </div>
      </aside>
    </div>
  </CRMPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import CRMPage from '../components/CRMPage.vue'
import ContactChip from '../components/ContactChip.vue'
import { useCRM } from '../composables/useCRM'
import { useCRMBook } from '../composables/useCRMBook'
import { useRecentContacts } from '../composables/useRecentContacts'
import {
  attentionItems,
  countdownLabel,
  feedByYear,
  frequencyLabel,
  groupReminders,
  staleContacts,
  type AttentionItem
} from '../utils/crm-feed'
import { avatarColor, nameInitials } from '../utils/avatar'
import { eventTypeLabel, moodLabel } from '../utils/event-labels'
import { daysUntil, formatEventDate } from '../utils/prm-format'
import type { BookSummary, PRMJournalEntry, PRMLifeEvent, PRMReminder, PRMTask } from '../types/prm'
import { APP_ID } from '../config'

/**
 * The home page of the relationship features, after Monica's dashboard: the
 * book's history by year on one tab, what needs doing on the other, and on the
 * side what is coming up and who was opened last.
 */

const { $gettext, $ngettext, current: locale } = useGettext()
const router = useRouter()
const crm = useCRM()
const { book, books, bookName, people, peopleList, nameOf, ready, call, write } = useCRMBook()
const { recent } = useRecentContacts()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const tab = ref<'timeline' | 'attention'>('timeline')

const summary = ref<BookSummary | null>(null)
const reminders = ref<PRMReminder[]>([])
const tasks = ref<PRMTask[]>([])
const events = ref<PRMLifeEvent[]>([])
const journal = ref<PRMJournalEntry[]>([])

const unavailable = computed(() => crm.available.value === false || !crm.userEnabled.value)
const now = () => Math.floor(Date.now() / 1000)

async function load(): Promise<void> {
  if (!book.value || unavailable.value) {
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [s, r, t, e, j] = await call((api) =>
      Promise.all([
        api.summary(book.value),
        api.upcomingReminders(book.value, { until: now() + 60 * 86400, limit: 200 }),
        api.openTasks(book.value, 200),
        api.listLifeEvents(book.value),
        api.listJournal(book.value, { limit: 40 })
      ])
    )
    summary.value = s
    reminders.value = r
    tasks.value = t
    events.value = e
    journal.value = j
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

const feed = computed(() => feedByYear(events.value, journal.value))
const feedCount = computed(() => feed.value.reduce((n, g) => n + g.items.length, 0))

const stale = computed(() =>
  staleContacts(summary.value, now(), crm.staleDays.value).filter((s) =>
    people.value.has(s.contact)
  )
)
const attention = computed(() => attentionItems(reminders.value, tasks.value, stale.value, now()))

const upcoming = computed(() =>
  groupReminders(reminders.value, now())
    .flatMap((g) => g.items)
    .filter((r) => r.days >= 0)
    .slice(0, 6)
)

const remindersThisWeek = computed(
  () => reminders.value.filter((r) => r.next_at !== null && daysUntil(r.next_at, now()) <= 7).length
)
const eventsThisYear = computed(
  () => events.value.filter((e) => e.date.year === new Date().getFullYear()).length
)

const recentPeople = computed(() =>
  recent.value
    .map((uid) => people.value.get(uid))
    .filter((c) => !!c)
    .slice(0, 6)
)

function tagLabel(kind: AttentionItem['kind']): string {
  if (kind === 'reminder') return $gettext('Reminder')
  if (kind === 'task') return $gettext('Task')
  return $gettext('Get in touch')
}

function attentionTitle(a: AttentionItem): string {
  if (a.kind === 'reminder') return a.reminder.label
  if (a.kind === 'task') return a.task.title
  return $gettext('Not heard from in a while')
}

function attentionHint(a: AttentionItem): string {
  if (a.kind === 'reminder') {
    return `${countdownLabel(a.days, $gettext, $ngettext)} · ${frequencyLabel(a.reminder.frequency, a.reminder.recur_every, $gettext, $ngettext)}`
  }
  if (a.kind === 'task') return countdownLabel(a.days, $gettext, $ngettext)
  return $gettext('Last interaction %{n} days ago', { n: String(a.days) })
}

function attentionContact(a: AttentionItem): string {
  if (a.kind === 'reminder') return a.reminder.contact
  if (a.kind === 'task') return a.task.contact
  return a.contact
}

async function dismiss(id: number): Promise<void> {
  busy.value = true
  try {
    await write((api) => api.dismissReminder(id))
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

async function complete(task: PRMTask): Promise<void> {
  busy.value = true
  try {
    await write((api) =>
      api.updateTask(task.id, {
        title: task.title,
        description: task.description,
        due_at: task.due_at,
        completed_at: now()
      })
    )
    await load()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

function openContact(uid: string) {
  if (!uid) return
  void router.push({ path: `/${APP_ID}/contact/${encodeURIComponent(uid)}` })
}

function goList() {
  void router.push({ path: `/${APP_ID}/list` })
}

function goReminders() {
  void router.push({ path: `/${APP_ID}/reminders` })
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
.home-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.5rem;
}

.home-stat {
  border: 0;
  background: none;
  padding: 0;
  font-size: 0.95rem;
  color: var(--oc-role-on-surface-variant);
}

button.home-stat {
  cursor: pointer;
}

button.home-stat:hover {
  color: var(--oc-role-on-surface);
  text-decoration: underline;
}

.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 21rem);
  gap: 2rem;
  align-items: start;
  margin-top: 0.5rem;
}

@media (max-width: 960px) {
  .home-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.home-tabs {
  display: inline-flex;
  gap: 0.15rem;
  padding: 0.2rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.6rem;
  margin-bottom: 1rem;
}

.home-tab {
  border: 0;
  border-radius: 0.45rem;
  padding: 0.45rem 0.8rem;
  background: transparent;
  font-size: 0.9rem;
  color: var(--oc-role-on-surface-variant);
  cursor: pointer;
}

.home-tab--active {
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface);
  font-weight: 600;
}

.home-tab-count {
  font-weight: 500;
  color: var(--oc-role-on-surface-variant);
}

.home-year-title {
  margin: 0.75rem 0 0.5rem;
  font-size: 1rem;
  font-weight: 700;
}

.home-year-count {
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--oc-role-on-surface-variant);
}

.home-items {
  list-style: none;
  margin: 0;
  padding: 0;
}

.home-item {
  display: flex;
  gap: 0.9rem;
  padding-bottom: 1rem;
  position: relative;
}

.home-item::before {
  content: '';
  position: absolute;
  left: 0.55rem;
  top: 1.4rem;
  bottom: 0.2rem;
  width: 1px;
  background: var(--oc-role-outline-variant);
}

.home-dot {
  width: 1.1rem;
  height: 1.1rem;
  flex: none;
  margin-top: 0.15rem;
  border-radius: 50%;
  background: var(--oc-role-surface-container-high);
  border: 2px solid var(--oc-role-primary);
  box-sizing: border-box;
}

.home-dot--journal {
  border-color: var(--oc-role-on-surface-variant);
}

.home-item-main {
  min-width: 0;
  flex: 1;
}

.home-item-main p {
  margin: 0.1rem 0;
}

.home-item-title {
  font-size: 0.95rem;
}

.home-muted {
  color: var(--oc-role-on-surface-variant);
  font-size: 0.88rem;
}

.home-clamp {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.home-with {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
  margin-top: 0.3rem;
}

.home-plain-name {
  font-size: 0.85rem;
  font-weight: 600;
}

.home-empty {
  color: var(--oc-role-on-surface-variant);
  font-size: 0.9rem;
}

.home-pad {
  margin: 0.5rem 0.75rem;
}

.home-attention {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.home-att {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 0.9rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
}

.home-att-main {
  flex: 1 1 14rem;
  min-width: 0;
}

.home-att-main p {
  margin: 0;
}

.home-att-title {
  font-weight: 600;
}

.home-tag {
  flex: none;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 0.15rem 0.55rem;
  border-radius: 999px;
  background: var(--oc-role-surface-container-high);
}

.home-tag--reminder {
  background: color-mix(in srgb, #f79009 18%, transparent);
}

.home-tag--task {
  background: color-mix(in srgb, #12b76a 18%, transparent);
}

.home-rail-title {
  margin: 0 0 0.5rem;
  font-size: 0.95rem;
  font-weight: 700;
}

.home-card {
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
  padding: 0.3rem;
  margin-bottom: 1.25rem;
}

.home-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.5rem 0.6rem;
  border: 0;
  border-radius: 0.5rem;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.home-row:hover {
  background: var(--oc-role-surface-container-high);
}

.home-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.home-row-title {
  font-size: 0.9rem;
  font-weight: 600;
}

.home-row-when {
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
}

.home-row-avatar {
  width: 1.9rem;
  height: 1.9rem;
  flex: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 0.7rem;
  font-weight: 700;
}
</style>
