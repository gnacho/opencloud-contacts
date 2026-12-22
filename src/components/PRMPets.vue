<template>
  <div class="prm-pets">
    <form class="prm-pet-form" @submit.prevent="submit">
      <input
        v-model="form.name"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('Name')"
        :aria-label="$gettext('Name')"
      />
      <select
        v-model="form.species"
        class="oc-text-input prm-species"
        :aria-label="$gettext('Species')"
      >
        <option v-for="option in speciesOptions" :key="option.slug" :value="option.slug">
          {{ option.label }}
        </option>
      </select>
      <input
        v-model="form.breed"
        type="text"
        class="oc-text-input prm-breed"
        :placeholder="$gettext('Breed')"
        :aria-label="$gettext('Breed')"
      />

      <div class="prm-pet-dates">
        <label class="prm-field">
          <span class="prm-field-label">{{ $gettext('Born') }}</span>
          <input
            v-model="form.born"
            type="date"
            class="oc-text-input"
            :aria-label="$gettext('Born')"
          />
        </label>
        <label class="prm-check">
          <input v-model="form.bornYearUnknown" type="checkbox" />
          {{ $gettext('Year unknown') }}
        </label>
        <label class="prm-field">
          <span class="prm-field-label">{{ $gettext('Died') }}</span>
          <input
            v-model="form.died"
            type="date"
            class="oc-text-input"
            :aria-label="$gettext('Died')"
          />
        </label>
        <label class="prm-check">
          <input v-model="form.diedYearUnknown" type="checkbox" />
          {{ $gettext('Year unknown') }}
        </label>
      </div>

      <oc-button type="submit" appearance="filled" :disabled="!form.name.trim() || busy">
        {{ editingId ? $gettext('Save') : $gettext('Add pet') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
      <p v-if="formError" class="prm-error">{{ formError }}</p>
    </form>

    <p v-if="!pets.length" class="prm-empty">{{ $gettext('No pets recorded.') }}</p>

    <ul v-else class="prm-list">
      <li
        v-for="pet in sorted"
        :key="pet.id"
        class="prm-pet"
        :class="{ 'prm-pet--gone': pet.died !== null }"
      >
        <span class="prm-pet-emoji" aria-hidden="true">{{ speciesEmoji(pet.species) }}</span>
        <div class="prm-pet-text">
          <span class="prm-pet-name">{{ pet.name }}</span>
          <span class="prm-pet-meta">{{ metaLabel(pet) }}</span>
        </div>
        <div class="prm-spacer" />
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(pet)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(pet)">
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
import { computed, reactive, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useConfirm } from '../composables/useConfirm'
import ConfirmDialog from './ConfirmDialog.vue'

import { ageOn, formatCivilDate, parseCivilInput } from '../utils/prm-format'
import { speciesEmoji, speciesLabel } from '../utils/species-labels'
import type { CivilDate, PetInput, PetSpecies, PRMPet } from '../types/prm'

const props = defineProps<{ pets: PRMPet[]; species: PetSpecies[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: PetInput]
  edit: [id: number, input: PetInput]
  remove: [id: number]
}>()

const { $gettext, $ngettext, current: locale } = useGettext()
const {
  pending: confirmation,
  ask: askConfirm,
  accept: acceptConfirm,
  decline: declineConfirm
} = useConfirm()

const editingId = ref<number | null>(null)
const formError = ref('')
const form = reactive({
  name: '',
  species: 'dog',
  breed: '',
  born: '',
  bornYearUnknown: false,
  died: '',
  diedYearUnknown: false
})

/**
 * The picker is built from the served catalogue, not from a copy kept here, so
 * a backend that knows a species this build does not still offers it. Sorted
 * by the translated label with `other` pinned last, because alphabetical order
 * is a different order in every language and "other" is never a first guess.
 */
const speciesOptions = computed(() => {
  const served = props.species.length
    ? props.species.map((s) => s.slug)
    : ['dog', 'cat', 'bird', 'fish', 'reptile', 'rabbit', 'rodent', 'horse', 'other']
  return served
    .map((slug) => ({ slug, label: speciesLabel(slug, $gettext) }))
    .sort((a, b) => {
      const otherLast = Number(a.slug === 'other') - Number(b.slug === 'other')
      return otherLast !== 0 ? otherLast : a.label.localeCompare(b.label, locale)
    })
})

/** Living pets first, then the ones that have died, newest record first. */
const sorted = computed(() =>
  [...props.pets].sort((a, b) => {
    const aliveFirst = Number(a.died !== null) - Number(b.died !== null)
    return aliveFirst !== 0 ? aliveFirst : b.created_at - a.created_at
  })
)

function civilLabel(date: CivilDate | null): string {
  return date ? formatCivilDate(date.year, date.month, date.day, locale) : ''
}

/**
 * Species, breed and dates as one quiet line.
 *
 * The age is only shown for a living pet with a known birth year: an age for a
 * pet that has died would be the age it would be now, which is not a fact
 * anybody wants to read.
 */
function metaLabel(pet: PRMPet): string {
  const parts = [speciesLabel(pet.species, $gettext)]
  if (pet.breed) parts.push(pet.breed)
  if (pet.born && !pet.died) {
    const age = ageOn(pet.born.year, pet.born.month, pet.born.day, new Date())
    parts.push(
      age === null
        ? $gettext('born %{date}', { date: civilLabel(pet.born) })
        : $ngettext('1 year old', '%{n} years old', age, { n: age })
    )
  } else if (pet.born) {
    parts.push($gettext('born %{date}', { date: civilLabel(pet.born) }))
  }
  if (pet.died) parts.push($gettext('died %{date}', { date: civilLabel(pet.died) }))
  return parts.join(' · ')
}

/** A stored civil date back into the value a `type="date"` input holds. */
function civilToInput(date: CivilDate | null): string {
  if (!date) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const year = date.year ?? new Date().getFullYear()
  return `${year}-${pad(date.month)}-${pad(date.day)}`
}

function startEdit(pet: PRMPet) {
  editingId.value = pet.id
  form.name = pet.name
  form.species = pet.species
  form.breed = pet.breed ?? ''
  form.born = civilToInput(pet.born)
  form.bornYearUnknown = pet.born !== null && pet.born.year === null
  form.died = civilToInput(pet.died)
  form.diedYearUnknown = pet.died !== null && pet.died.year === null
  formError.value = ''
}

function cancel() {
  editingId.value = null
  form.name = ''
  form.species = 'dog'
  form.breed = ''
  form.born = ''
  form.bornYearUnknown = false
  form.died = ''
  form.diedYearUnknown = false
  formError.value = ''
}

/** An empty field is "not recorded", which is null, not a date of zero. */
function civilFromForm(value: string, yearUnknown: boolean): CivilDate | null {
  if (!value.trim()) return null
  const parts = parseCivilInput(value)
  if (!parts) return null
  return { year: yearUnknown ? null : parts.year, month: parts.month, day: parts.day }
}

function submit() {
  const name = form.name.trim()
  if (!name) return

  if (form.born.trim() && !parseCivilInput(form.born)) {
    formError.value = $gettext('That birth date is not a date.')
    return
  }
  if (form.died.trim() && !parseCivilInput(form.died)) {
    formError.value = $gettext('That date of death is not a date.')
    return
  }

  const born = civilFromForm(form.born, form.bornYearUnknown)
  const died = civilFromForm(form.died, form.diedYearUnknown)

  // The backend refuses a death before a birth when both years are known; the
  // same check here is a sentence instead of a 400. With a year missing the
  // order is unknowable, so the pair is sent as typed.
  if (born?.year && died?.year && isBefore(died, born)) {
    formError.value = $gettext('A pet cannot die before it was born.')
    return
  }

  // This form has no field for the note, and the endpoint replaces the row:
  // editing a breed used to delete whatever had been written about the
  // animal somewhere else (#234).
  const current = props.pets.find((p) => p.id === editingId.value)
  const input: PetInput = {
    name,
    species: form.species,
    breed: form.breed.trim(),
    born,
    died,
    ...(current ? { note: current.note ?? '' } : {})
  }
  if (editingId.value !== null) emit('edit', editingId.value, input)
  else emit('add', input)
  cancel()
}

/** Compares two dates whose years are both known. */
function isBefore(a: CivilDate, b: CivilDate): boolean {
  if (a.year !== b.year) return (a.year ?? 0) < (b.year ?? 0)
  if (a.month !== b.month) return a.month < b.month
  return a.day < b.day
}

async function remove(pet: PRMPet) {
  if (!(await askConfirm($gettext('Delete the pet "%{name}"?', { name: pet.name })))) return
  emit('remove', pet.id)
}
</script>

<style scoped>
.prm-pet-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.prm-grow {
  flex: 1;
  min-width: 10rem;
}

.prm-species {
  max-width: 9rem;
}

.prm-breed {
  max-width: 10rem;
}

.prm-pet-dates {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  flex-basis: 100%;
}

.prm-field {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.prm-field-label {
  font-size: 0.8rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-check {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.8rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-error {
  flex-basis: 100%;
  margin: 0;
  font-size: 0.8rem;
  color: var(--oc-role-error);
}

.prm-empty {
  color: var(--oc-role-on-surface-variant);
  font-size: 0.9rem;
}

.prm-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.prm-pet {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  font-size: 0.9rem;
}

.prm-pet:last-child {
  border-bottom: none;
}

.prm-pet--gone .prm-pet-name {
  color: var(--oc-role-on-surface-variant);
}

.prm-pet-emoji {
  font-size: 1.1rem;
  line-height: 1;
}

.prm-pet-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.prm-pet-name {
  word-break: break-word;
}

.prm-pet-meta {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  word-break: break-word;
}

.prm-spacer {
  flex: 1;
}
</style>
