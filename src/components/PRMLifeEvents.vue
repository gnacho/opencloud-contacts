<template>
  <div class="prm-events">
    <oc-spinner v-if="loading && !loaded" size="small" />

    <template v-else>
      <form class="prm-event-form" @submit.prevent="submit">
        <select
          v-model="form.type"
          class="oc-text-input prm-event-type"
          :aria-label="$gettext('Kind of event')"
        >
          <optgroup v-for="section in sections" :key="section.group" :label="section.label">
            <option v-for="option in section.options" :key="option.slug" :value="option.slug">
              {{ option.label }}
            </option>
          </optgroup>
        </select>

        <input
          v-model="form.title"
          type="text"
          class="oc-text-input prm-grow"
          :placeholder="$gettext('What happened')"
          :aria-label="$gettext('What happened')"
        />
        <input
          v-model="form.place"
          type="text"
          class="oc-text-input prm-event-place"
          :placeholder="$gettext('Where')"
          :aria-label="$gettext('Where')"
        />

        <!-- The year is required and the month and day are not, which is the
             inverse of a birthday: a history is grouped by year, and "they
             moved in 2011" is a thing people remember. -->
        <div class="prm-event-date">
          <label class="prm-field">
            <span class="prm-field-label">{{ $gettext('Year') }}</span>
            <input
              v-model.number="form.year"
              type="number"
              min="1"
              max="9999"
              required
              class="oc-text-input prm-event-year"
              :aria-label="$gettext('Year')"
            />
          </label>
          <label class="prm-field">
            <span class="prm-field-label">{{ $gettext('Month') }}</span>
            <select v-model="form.month" class="oc-text-input" :aria-label="$gettext('Month')">
              <option value="">{{ $gettext('Unknown') }}</option>
              <option v-for="m in 12" :key="m" :value="String(m)">{{ monthName(m) }}</option>
            </select>
          </label>
          <label class="prm-field">
            <span class="prm-field-label">{{ $gettext('Day') }}</span>
            <select
              v-model="form.day"
              class="oc-text-input"
              :disabled="!form.month"
              :aria-label="$gettext('Day')"
            >
              <option value="">{{ $gettext('Unknown') }}</option>
              <option v-for="d in daysInMonth" :key="d" :value="String(d)">{{ d }}</option>
            </select>
          </label>
        </div>

        <textarea
          v-model="form.description"
          rows="2"
          class="oc-textarea prm-grow"
          :placeholder="$gettext('Anything worth remembering about it')"
          :aria-label="$gettext('Anything worth remembering about it')"
        />

        <fieldset class="prm-participants">
          <legend>{{ $gettext('Who was there') }}</legend>
          <!-- The contact in view is always on the list and cannot be taken
               off here: an event they were not at does not belong on their
               page, and removing them would be a way of making it vanish
               without saying so. The editor below the list does that
               explicitly. -->
          <ul class="prm-participant-list">
            <li class="prm-participant">
              <span class="prm-participant-name">{{ ownName }}</span>
              <span class="prm-participant-tag">{{ $gettext('this contact') }}</span>
            </li>
            <li v-for="(p, i) in form.others" :key="i" class="prm-participant">
              <span class="prm-participant-name">{{ participantName(p) }}</span>
              <input
                v-model="p.role"
                type="text"
                class="oc-text-input prm-participant-role"
                :placeholder="$gettext('Their part in it')"
                :aria-label="$gettext('Their part in it')"
              />
              <oc-button
                type="button"
                appearance="raw"
                :aria-label="$gettext('Remove from the list')"
                @click="form.others.splice(i, 1)"
              >
                <oc-icon name="close" size="small" />
              </oc-button>
            </li>
          </ul>

          <div class="prm-participant-add">
            <select
              v-model="pick"
              class="oc-text-input"
              :aria-label="$gettext('Add somebody from this address book')"
            >
              <option value="">{{ $gettext('Add a contact') }}</option>
              <option v-for="c in candidates" :key="c.uid" :value="c.uid">
                {{ c.displayName }}
              </option>
            </select>
            <input
              v-model="guest"
              type="text"
              class="oc-text-input"
              :placeholder="$gettext('or somebody not in the address book')"
              :aria-label="$gettext('or somebody not in the address book')"
              @keydown.enter.prevent="addGuest"
            />
            <!-- Explicitly not a submit: a button inside a form submits it by
                 default, so adding a participant would file the event. -->
            <oc-button
              type="button"
              appearance="raw"
              :disabled="!pick && !guest.trim()"
              @click="addPerson"
            >
              {{ $gettext('Add') }}
            </oc-button>
          </div>
        </fieldset>

        <p v-if="editingId !== null" class="prm-event-shared" role="note">
          {{ sharedWarning }}
        </p>

        <div class="prm-event-actions">
          <oc-button type="submit" appearance="filled" :disabled="!form.year || busy">
            {{ editingId !== null ? $gettext('Save') : $gettext('Add event') }}
          </oc-button>
          <oc-button v-if="editingId !== null" type="button" appearance="raw" @click="cancel">
            {{ $gettext('Cancel') }}
          </oc-button>
        </div>
        <p v-if="formError" class="prm-error">{{ formError }}</p>
      </form>

      <p v-if="notice" class="prm-event-notice" role="status">{{ notice }}</p>

      <p v-if="!events.length" class="prm-empty">{{ $gettext('No life events recorded.') }}</p>

      <ul v-else class="prm-list">
        <li v-for="event in sorted" :key="event.id" class="prm-event">
          <span class="prm-event-emoji" aria-hidden="true">{{ eventTypeEmoji(event.type) }}</span>
          <div class="prm-event-text">
            <span class="prm-event-title">{{ titleOf(event) }}</span>
            <span class="prm-event-meta">{{ metaLabel(event) }}</span>
            <span v-if="event.description" class="prm-event-body">{{ event.description }}</span>
            <span v-if="othersOf(event).length" class="prm-event-with">
              {{ withLabel(event) }}
            </span>
          </div>
          <div class="prm-spacer" />
          <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(event)">
            <oc-icon name="edit" size="small" />
          </oc-button>
          <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(event)">
            <oc-icon name="delete-bin" size="small" />
          </oc-button>
        </li>
      </ul>
    </template>
    <confirm-dialog
      v-if="confirmation"
      :confirmation="confirmation"
      @confirm="acceptConfirm"
      @cancel="declineConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'

import { eventGroupLabel, eventTypeEmoji, eventTypeLabel } from '../utils/event-labels'
import { formatEventDate } from '../utils/prm-format'
import type {
  LifeEventInput,
  LifeEventParticipant,
  LifeEventType,
  ParticipantInput,
  PRMLifeEvent
} from '../types/prm'

const props = withDefaults(
  defineProps<{
    events: PRMLifeEvent[]
    types: LifeEventType[]
    /** vCard UID of the contact whose page this is. */
    uid: string
    /** Contacts of this address book, to turn stored UIDs into names. */
    contacts?: Array<{ uid: string; displayName: string }>
    /** Result of the last deletion, which the parent gets from the server. */
    notice?: string
    busy?: boolean
    loading?: boolean
    loaded?: boolean
    /**
     * Write it, answering whether it reached the server.
     *
     * A prop and not an event because the answer is the point: `emit` cannot
     * carry one back, and this form used to clear itself on submit without
     * one, so a write that did not get through took the text with it (#215).
     */
    save: (input: LifeEventInput) => Promise<boolean>
    /** Same contract as `save`, for one that already exists. */
    update: (id: number, input: LifeEventInput) => Promise<boolean>
  }>(),
  { contacts: () => [], notice: '', busy: false, loading: false, loaded: false }
)

const emit = defineEmits<{
  remove: [id: number]
}>()

const { $gettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const editingId = ref<number | null>(null)
const formError = ref('')
const pick = ref('')
const guest = ref('')

const form = reactive({
  type: 'other',
  title: '',
  place: '',
  description: '',
  year: new Date().getFullYear(),
  // Held as strings because a `<select>` binds strings, and '' is the honest
  // value of "unknown": 0 would be a month.
  month: '',
  day: '',
  others: [] as ParticipantInput[]
})

const byUid = computed(() => new Map(props.contacts.map((c) => [c.uid, c.displayName])))

function nameOf(uid: string): string {
  // A UID with no contact on hand is a contact of this book that is not in the
  // list we were given, or one deleted elsewhere. Showing the UID is ugly and
  // honest; showing nothing would lose the participant.
  return byUid.value.get(uid) ?? uid
}

const ownName = computed(() => nameOf(props.uid))

/** Everybody else in the address book, minus whoever is already on the list. */
const candidates = computed(() => {
  const taken = new Set([props.uid, ...form.others.map((p) => p.contact).filter(Boolean)])
  return [...props.contacts]
    .filter((c) => !taken.has(c.uid))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, locale))
})

/**
 * The picker, as the sections the backend's groups define, in the served
 * order. The order is not recomputed here: the labels are translated, and
 * sorting translations gives a different order in every language, which is an
 * order nobody can learn.
 */
const sections = computed(() => {
  const served = props.types.length ? props.types : [{ slug: 'other', group: 'other' }]
  const out: Array<{
    group: string
    label: string
    options: Array<{ slug: string; label: string }>
  }> = []
  for (const type of served) {
    let section = out.find((s) => s.group === type.group)
    if (!section) {
      section = { group: type.group, label: eventGroupLabel(type.group, $gettext), options: [] }
      out.push(section)
    }
    section.options.push({ slug: type.slug, label: eventTypeLabel(type.slug, $gettext) })
  }
  return out
})

/** Newest first, by when it happened and not by when it was typed. */
const sorted = computed(() =>
  [...props.events].sort((a, b) => {
    const ay = b.date.year - a.date.year
    if (ay !== 0) return ay
    const am = (b.date.month ?? 0) - (a.date.month ?? 0)
    if (am !== 0) return am
    const ad = (b.date.day ?? 0) - (a.date.day ?? 0)
    return ad !== 0 ? ad : b.id - a.id
  })
)

const daysInMonth = computed(() => {
  const month = Number(form.month)
  if (!month) return 31
  const lengths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  // February gets 29 unless the year rules it out, so a leap day can be typed
  // and a non-leap year cannot be given one.
  if (month === 2 && form.year) return isLeap(form.year) ? 29 : 28
  return lengths[month - 1]
})

// A day that no longer fits is dropped rather than kept out of sight: taking
// the month away leaves a day belonging to no month, and moving to February
// can leave a 30th nobody can see to correct. Either one would be sent to a
// backend that rejects it, with the offending control blank on screen.
watch(
  () => [form.month, form.year],
  () => {
    if (!form.month) {
      form.day = ''
      return
    }
    if (form.day && Number(form.day) > daysInMonth.value) form.day = ''
  }
)

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function monthName(month: number): string {
  return new Date(Date.UTC(2000, month - 1, 15, 12)).toLocaleDateString(locale, {
    month: 'long',
    timeZone: 'UTC'
  })
}

function titleOf(event: PRMLifeEvent): string {
  // An event with no title of its own is named by its type, which is why the
  // catalogue has wording for every slug it serves.
  return event.title || eventTypeLabel(event.type, $gettext)
}

function metaLabel(event: PRMLifeEvent): string {
  const parts = [formatEventDate(event.date.year, event.date.month, event.date.day, locale)]
  if (event.title) parts.push(eventTypeLabel(event.type, $gettext))
  if (event.place) parts.push(event.place)
  return parts.join(' · ')
}

/** The participants other than the contact whose page this is. */
function othersOf(event: PRMLifeEvent): LifeEventParticipant[] {
  return event.participants.filter((p) => p.contact !== props.uid)
}

function participantLabel(p: LifeEventParticipant): string {
  const name = p.contact ? nameOf(p.contact) : (p.name ?? '')
  return p.role ? $gettext('%{name} (%{role})', { name, role: p.role }) : name
}

function withLabel(event: PRMLifeEvent): string {
  return $gettext('With %{people}', {
    people: othersOf(event).map(participantLabel).join(', ')
  })
}

function participantName(p: ParticipantInput): string {
  return p.contact ? nameOf(p.contact) : (p.name ?? '')
}

/** Everybody the pending edit would also change, named. */
const sharedWarning = computed(() => {
  const names = form.others.map(participantName).filter(Boolean)
  if (!names.length) return $gettext('Only this contact was at this event.')
  return $gettext('This event is shared: saving it also changes it for %{people}.', {
    people: names.join(', ')
  })
})

function addGuest() {
  const name = guest.value.trim()
  if (!name) return
  form.others.push({ name, role: '' })
  guest.value = ''
}

function addPerson() {
  if (pick.value) {
    form.others.push({ contact: pick.value, role: '' })
    pick.value = ''
    return
  }
  addGuest()
}

function startEdit(event: PRMLifeEvent) {
  editingId.value = event.id
  form.type = event.type
  form.title = event.title ?? ''
  form.place = event.place ?? ''
  form.description = event.description ?? ''
  form.year = event.date.year
  form.month = event.date.month ? String(event.date.month) : ''
  form.day = event.date.day ? String(event.date.day) : ''
  form.others = othersOf(event).map((p) => ({
    contact: p.contact,
    name: p.name,
    role: p.role ?? ''
  }))
  formError.value = ''
}

function cancel() {
  editingId.value = null
  form.type = 'other'
  form.title = ''
  form.place = ''
  form.description = ''
  form.year = new Date().getFullYear()
  form.month = ''
  form.day = ''
  form.others = []
  pick.value = ''
  guest.value = ''
  formError.value = ''
}

async function submit() {
  const year = Number(form.year)
  if (!year || year < 1 || year > 9999) {
    formError.value = $gettext('A life event needs the year it happened.')
    return
  }
  if (form.day && !form.month) {
    formError.value = $gettext('A day with no month is not a date.')
    return
  }

  const input: LifeEventInput = {
    type: form.type,
    title: form.title.trim(),
    place: form.place.trim(),
    description: form.description.trim(),
    date: {
      year,
      month: form.month ? Number(form.month) : null,
      day: form.day ? Number(form.day) : null
    },
    // The contact in view goes first and is always included: this is their
    // page, and an event they were not at does not belong on it.
    participants: [
      { contact: props.uid },
      ...form.others
        .map((p) => ({
          contact: p.contact?.trim() || undefined,
          name: p.contact ? undefined : p.name?.trim(),
          role: p.role?.trim() || undefined
        }))
        .filter((p) => p.contact || p.name)
    ]
  }

  const landed =
    editingId.value !== null ? await props.update(editingId.value, input) : await props.save(input)
  // Only a write that got through may empty the form. The text here has no
  // other copy, so clearing it before knowing threw away what was written and
  // left nothing to retry with (#215).
  if (landed) cancel()
}

async function remove(event: PRMLifeEvent) {
  // The confirmation names the other participants rather than asking a generic
  // question: this deletes a shared row, so it takes the event off their pages
  // too, and that is not something to find out afterwards.
  const others = othersOf(event)
  const question = others.length
    ? $gettext('Delete "%{title}"? It will also be removed from %{people}.', {
        title: titleOf(event),
        people: others.map(participantLabel).join(', ')
      })
    : $gettext('Delete "%{title}"?', { title: titleOf(event) })
  if (!(await askConfirm(question))) return
  emit('remove', event.id)
}
</script>

<style scoped>
.prm-events {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-small);
}

.prm-event-form {
  display: flex;
  flex-wrap: wrap;
  gap: var(--oc-space-xsmall);
  align-items: flex-end;
}

.prm-grow {
  flex: 1 1 12rem;
}

.prm-event-type {
  flex: 0 1 12rem;
}

.prm-event-place {
  flex: 0 1 10rem;
}

.prm-event-date {
  display: flex;
  gap: var(--oc-space-xsmall);
  align-items: flex-end;
  flex-wrap: wrap;
}

.prm-event-year {
  width: 6rem;
}

.prm-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.prm-field-label {
  font-size: var(--oc-font-size-xsmall);
  color: var(--oc-role-on-surface-variant);
}

.prm-participants {
  flex: 1 1 100%;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: var(--oc-space-xsmall);
  padding: var(--oc-space-xsmall);
}

.prm-participants legend {
  font-size: var(--oc-font-size-xsmall);
  color: var(--oc-role-on-surface-variant);
  padding: 0 var(--oc-space-xsmall);
}

.prm-participant-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.prm-participant {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
}

.prm-participant-name {
  font-weight: 600;
}

.prm-participant-tag {
  font-size: var(--oc-font-size-xsmall);
  color: var(--oc-role-on-surface-variant);
}

.prm-participant-role {
  flex: 0 1 10rem;
}

.prm-participant-add {
  display: flex;
  gap: var(--oc-space-xsmall);
  margin-top: var(--oc-space-xsmall);
  flex-wrap: wrap;
}

.prm-event-actions {
  display: flex;
  gap: var(--oc-space-xsmall);
  flex: 1 1 100%;
}

.prm-event-shared,
.prm-event-notice {
  flex: 1 1 100%;
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.prm-error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--oc-role-error);
  font-size: var(--oc-font-size-small);
}

.prm-empty {
  color: var(--oc-role-on-surface-variant);
  font-size: var(--oc-font-size-small);
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.prm-event {
  display: flex;
  align-items: flex-start;
  gap: var(--oc-space-xsmall);
}

.prm-event-emoji {
  font-size: 1.25rem;
  line-height: 1.4;
}

.prm-event-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.prm-event-title {
  font-weight: 600;
}

.prm-event-meta,
.prm-event-with {
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.prm-event-body {
  font-size: var(--oc-font-size-small);
  white-space: pre-wrap;
}

.prm-spacer {
  flex: 1 1 auto;
}
</style>
