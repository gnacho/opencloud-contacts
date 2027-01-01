<template>
  <div class="prm-activities">
    <form class="prm-activity-form" @submit.prevent="submit">
      <select v-model="form.kind" class="oc-text-input prm-kind" :aria-label="$gettext('Kind')">
        <option value="call">{{ $gettext('Phone call') }}</option>
        <option value="meeting">{{ $gettext('Met in person') }}</option>
        <option value="message">{{ $gettext('Message') }}</option>
        <option value="email">{{ $gettext('Email') }}</option>
        <option value="letter">{{ $gettext('Letter') }}</option>
        <option value="other">{{ $gettext('Other') }}</option>
      </select>
      <input
        v-model="form.summary"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('What did you talk about?')"
      />
      <input
        v-model="form.date"
        type="date"
        class="oc-text-input prm-day"
        :aria-label="$gettext('When')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!form.summary.trim() || busy">
        {{ editingId ? $gettext('Save') : $gettext('Log it') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
      <!-- The long form only appears once there is something to detail, so
           logging a quick call stays a single line. -->
      <textarea
        v-if="form.summary.trim() || form.description"
        v-model="form.description"
        class="oc-text-input prm-activity-detail"
        rows="3"
        :placeholder="$gettext('Details (optional)')"
      />

      <!-- Same reasoning as the guest list of a life event, and the same
           shape, with one difference: the server stores contacts here, so
           there is no free-text name. Somebody who is not in the address book
           cannot be a participant, and offering a box for their name would be
           offering something that gets dropped on save. -->
      <fieldset v-if="form.summary.trim() || form.others.length" class="prm-participants">
        <legend>{{ $gettext('Who else was there') }}</legend>
        <ul class="prm-participant-list">
          <li v-for="locked in lockedUids" :key="locked" class="prm-participant">
            <span class="prm-participant-name">{{ nameOf(locked) }}</span>
            <span class="prm-participant-tag">{{ lockedTag(locked) }}</span>
          </li>
          <li v-for="(uidOther, i) in form.others" :key="uidOther" class="prm-participant">
            <span class="prm-participant-name">{{ nameOf(uidOther) }}</span>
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
          <!-- Explicitly not a submit: a button inside a form submits it by
               default, so adding a participant would file the interaction. -->
          <oc-button type="button" appearance="raw" :disabled="!pick" @click="addPerson">
            {{ $gettext('Add') }}
          </oc-button>
        </div>

        <p v-if="editingId !== null" class="prm-activity-shared" role="note">
          {{ sharedWarning }}
        </p>
      </fieldset>
    </form>

    <p v-if="!activities.length" class="prm-empty">{{ $gettext('No interactions logged yet.') }}</p>

    <ul v-else class="prm-list">
      <li v-for="activity in sorted" :key="activity.id" class="prm-activity">
        <oc-icon :name="iconFor(activity.kind)" size="small" class="prm-activity-icon" />
        <div class="prm-activity-main">
          <span class="prm-activity-summary">{{ activity.summary }}</span>
          <span class="prm-activity-when" :title="formatInstantLong(activity.happened_at, locale)">
            {{ kindLabel(activity.kind) }} · {{ formatInstant(activity.happened_at, locale) }}
          </span>
          <p v-if="activity.description" class="prm-activity-body">{{ activity.description }}</p>
          <!-- Why an interaction nobody logged here is on this page. The
               server answers by who was there, not by who it was filed under,
               so a lunch logged on another contact's page shows up on this one
               too; without this line it would look like a duplicate. -->
          <span v-if="othersOf(activity).length" class="prm-activity-with">
            {{ withLabel(activity) }}
          </span>
        </div>
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(activity)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(activity)">
          <oc-icon name="delete-bin" size="small" />
        </oc-button>
      </li>
    </ul>
    <confirm-dialog
      v-if="confirmation"
      :confirmation="confirmation"
      @confirm="acceptConfirm"
      @cancel="declineConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'
import {
  dateInputToUnix,
  formatInstant,
  formatInstantLong,
  unixToDateInput
} from '../utils/prm-format'
import type { ActivityInput, ActivityKind, PRMActivity } from '../types/prm'

const props = withDefaults(
  defineProps<{
    activities: PRMActivity[]
    /** vCard UID of the contact whose page this is. */
    uid: string
    /** Contacts of this address book, to turn stored UIDs into names. */
    contacts?: Array<{ uid: string; displayName: string }>
    busy?: boolean
    /**
     * Write it, answering whether it reached the server.
     *
     * A prop and not an event because the answer is the point: `emit` cannot
     * carry one back, and this form used to clear itself on submit without
     * one, so a write that did not get through took the text with it (#215).
     */
    save: (input: ActivityInput) => Promise<boolean>
    /** Same contract as `save`, for one that already exists. */
    update: (id: number, input: ActivityInput) => Promise<boolean>
  }>(),
  { contacts: () => [], busy: false }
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
const pick = ref('')
const form = reactive({
  kind: 'call' as ActivityKind,
  summary: '',
  description: '',
  date: unixToDateInput(Math.floor(Date.now() / 1000)),
  /** The removable part of the guest list; the locked ones are kept apart. */
  others: [] as string[]
})

/** Most recent interaction first: that is the question being asked here. */
const sorted = computed(() => [...props.activities].sort((a, b) => b.happened_at - a.happened_at))

const byUid = computed(() => new Map(props.contacts.map((c) => [c.uid, c.displayName])))

function nameOf(uid: string): string {
  // A UID with no contact on hand is one of this book that is not in the list
  // we were given, or one deleted elsewhere. Showing the UID is ugly and
  // honest; showing nothing would lose the participant.
  return byUid.value.get(uid) ?? uid
}

/**
 * The participants this form cannot take off.
 *
 * Two of them, and for different reasons. The contact the interaction is filed
 * under is kept by the server whatever we send, so offering to remove them
 * would be offering something that silently comes back. The contact whose page
 * this is cannot come off either: an interaction they were not at does not
 * belong on their page, and removing them here would make it vanish from the
 * list being edited without saying so.
 *
 * They are usually the same person. They differ when the interaction was
 * logged on somebody else's page and shows up here because this contact was
 * there too.
 */
const lockedUids = computed(() => {
  const owner = editingId.value === null ? props.uid : currentOwner.value
  return owner && owner !== props.uid ? [owner, props.uid] : [props.uid]
})

/** Who the interaction being edited belongs to, which may not be this page. */
const currentOwner = computed(() => {
  if (editingId.value === null) return props.uid
  return props.activities.find((a) => a.id === editingId.value)?.contact ?? props.uid
})

function lockedTag(uid: string): string {
  if (uid === props.uid) return $gettext('this contact')
  return $gettext('logged on their page')
}

/** Everybody else in the address book, minus whoever is already on the list. */
const candidates = computed(() => {
  const taken = new Set([...lockedUids.value, ...form.others])
  return [...props.contacts]
    .filter((c) => !taken.has(c.uid))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, locale))
})

function addPerson() {
  const uid = pick.value
  if (!uid) return
  if (!form.others.includes(uid) && !lockedUids.value.includes(uid)) form.others.push(uid)
  pick.value = ''
}

/** The participants of an interaction other than the contact whose page this is. */
function othersOf(activity: PRMActivity): string[] {
  return (activity.participants ?? []).filter((c) => c !== props.uid)
}

function withLabel(activity: PRMActivity): string {
  return $gettext('With %{people}', {
    people: othersOf(activity).map(nameOf).join(', ')
  })
}

/** Everybody the pending edit would also change, named. */
const sharedWarning = computed(() => {
  const names = [...lockedUids.value.filter((c) => c !== props.uid), ...form.others].map(nameOf)
  if (!names.length) return $gettext('Only this contact was at this interaction.')
  return $gettext('This interaction is shared: saving it also changes it for %{people}.', {
    people: names.join(', ')
  })
})

function iconFor(kind: string): string {
  switch (kind) {
    case 'call':
      return 'phone'
    case 'meeting':
      return 'user-received'
    case 'message':
      return 'chat-1'
    case 'email':
      return 'mail'
    case 'letter':
      return 'mail-send'
    default:
      return 'chat-3'
  }
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'call':
      return $gettext('Phone call')
    case 'meeting':
      return $gettext('Met in person')
    case 'message':
      return $gettext('Message')
    case 'email':
      return $gettext('Email')
    case 'letter':
      return $gettext('Letter')
    default:
      return $gettext('Other')
  }
}

function startEdit(activity: PRMActivity) {
  editingId.value = activity.id
  form.kind = activity.kind
  form.summary = activity.summary
  form.description = activity.description ?? ''
  form.date = unixToDateInput(activity.happened_at)
  // The locked ones are shown from lockedUids, so they are not repeated here.
  // Reading editingId before this line is why currentOwner already answers.
  const locked = new Set(lockedUids.value)
  form.others = (activity.participants ?? []).filter((c) => !locked.has(c))
}

function cancel() {
  editingId.value = null
  form.kind = 'call'
  form.summary = ''
  form.description = ''
  form.date = unixToDateInput(Math.floor(Date.now() / 1000))
  form.others = []
  pick.value = ''
}

async function submit() {
  const summary = form.summary.trim()
  if (!summary) return
  // An interaction without a date happened now: the common case is logging a
  // call right after hanging up.
  // The form only shows the day, so an edit that leaves it alone keeps the time.
  const current = props.activities.find((a) => a.id === editingId.value)
  const happened =
    current && form.date === unixToDateInput(current.happened_at)
      ? current.happened_at
      : (dateInputToUnix(form.date) ?? Math.floor(Date.now() / 1000))
  // The whole guest list, locked ones included, not just the removable part.
  // An edit replaces the list on the server, and the only name it puts back by
  // itself is the owner's: sending only `others` from a guest's page would
  // take that guest off their own interaction.
  const participants = [...new Set([...lockedUids.value, ...form.others])]
  const input: ActivityInput = {
    kind: form.kind,
    summary,
    description: form.description.trim(),
    happened_at: happened,
    participants
  }
  let landed: boolean
  if (editingId.value !== null) {
    landed = await props.update(editingId.value, input)
  } else {
    landed = await props.save(input)
  }
  // Only a write that got through may empty the form. The text here has no
  // other copy, so clearing it before knowing threw away what was written and
  // left nothing to retry with (#215).
  if (landed) cancel()
}

async function remove(activity: PRMActivity) {
  // Naming the other people rather than warning generically: deleting a lunch
  // with two friends deletes it for them too, and "this will also affect other
  // contacts" is a sentence that makes somebody click through it.
  const others = othersOf(activity).map(nameOf)
  const question = others.length
    ? $gettext('Delete the interaction "%{label}"? It also removes it for %{people}.', {
        label: activity.summary,
        people: others.join(', ')
      })
    : $gettext('Delete the interaction "%{label}"?', { label: activity.summary })
  if (!(await askConfirm(question))) return
  emit('remove', activity.id)
}
</script>

<style scoped>
.prm-activity-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.prm-grow {
  flex: 1;
  min-width: 12rem;
}

.prm-kind {
  max-width: 10rem;
}

.prm-day {
  max-width: 11rem;
}

.prm-activity-detail {
  flex-basis: 100%;
  resize: vertical;
  font-family: inherit;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.prm-activity {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
}

.prm-activity:last-child {
  border-bottom: none;
}

.prm-activity-icon {
  color: var(--oc-role-on-surface-variant);
  margin-top: 0.15rem;
}

.prm-activity-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.prm-activity-summary {
  font-size: 0.9rem;
  word-break: break-word;
}

.prm-activity-when {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-activity-body {
  margin: 0.35rem 0 0;
  font-size: 0.85rem;
  line-height: 1.5;
  white-space: pre-wrap;
  color: var(--oc-role-on-surface-variant);
}

.prm-empty {
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0;
}

/* The guest list, as the one in PRMLifeEvents, using this file's own muted
   colour token rather than importing the other one's: mixing two colour
   systems in one panel is how a theme ends up with two greys. */
.prm-participants {
  flex: 1 1 100%;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 3px;
  padding: 0.5rem;
}

.prm-participants legend {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  padding: 0 0.35rem;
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
  gap: 0.5rem;
}

.prm-participant-name {
  font-weight: 600;
  font-size: 0.85rem;
}

.prm-participant-tag {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-participant-add {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
  flex-wrap: wrap;
}

.prm-activity-with,
.prm-activity-shared {
  font-size: 0.8rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-activity-shared {
  flex: 1 1 100%;
  margin: 0.35rem 0 0;
}
</style>
