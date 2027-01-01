<template>
  <CRMPage
    v-model:book="book"
    :title="$gettext('Pets')"
    :subtitle="$gettext('The pets of your contacts, so their names and ages are never a guess.')"
    :books="books"
    :loading="loading"
    :unavailable="unavailable"
    :error="error"
  >
    <form class="pets-form" @submit.prevent="create">
      <select
        v-model="form.owner"
        class="oc-text-input"
        :aria-label="$gettext('Whose pet')"
        required
      >
        <option value="" disabled>{{ $gettext('Whose pet') }}</option>
        <option v-for="c in peopleList" :key="c.uid" :value="c.uid">{{ c.displayName }}</option>
      </select>
      <input
        v-model="form.name"
        type="text"
        class="oc-text-input pets-grow"
        :aria-label="$gettext('Name')"
        :placeholder="$gettext('Name')"
      />
      <select v-model="form.species" class="oc-text-input" :aria-label="$gettext('Species')">
        <option v-for="s in speciesOptions" :key="s" :value="s">
          {{ speciesLabel(s, $gettext) }}
        </option>
      </select>
      <input
        v-model="form.breed"
        type="text"
        class="oc-text-input pets-grow"
        :aria-label="$gettext('Breed')"
        :placeholder="$gettext('Breed (optional)')"
      />
      <input
        v-model="form.born"
        type="date"
        class="oc-text-input pets-born"
        :aria-label="$gettext('Born (optional)')"
        :title="$gettext('Born (optional)')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!canCreate || busy">
        {{ $gettext('Add pet') }}
      </oc-button>
    </form>

    <div class="pets-filters" role="group" :aria-label="$gettext('Show')">
      <button
        v-for="f in filters"
        :key="f.id"
        type="button"
        class="pets-filter"
        :class="{ 'pets-filter--active': filter === f.id }"
        :aria-pressed="filter === f.id"
        @click="filter = f.id"
      >
        {{ f.label }}
      </button>
      <span class="pets-count">{{
        $ngettext('%{n} pet', '%{n} pets', shown.length, { n: String(shown.length) })
      }}</span>
    </div>

    <p v-if="!shown.length" class="pets-empty">{{ $gettext('No pets to show.') }}</p>

    <div class="pets-grid">
      <article
        v-for="{ pet, owner } in shown"
        :key="pet.id"
        class="pets-card"
        :class="{ 'pets-card--gone': !!pet.died }"
      >
        <div class="pets-card-head">
          <span class="pets-tile" aria-hidden="true">{{ speciesEmoji(pet.species) }}</span>
          <div class="pets-card-main">
            <p class="pets-name">
              {{ pet.name }}
              <span v-if="pet.died" class="pets-memoriam">{{ $gettext('In memoriam') }}</span>
            </p>
            <p class="pets-muted">
              {{ speciesLabel(pet.species, $gettext)
              }}<template v-if="pet.breed"> · {{ pet.breed }}</template>
            </p>
            <p class="pets-muted">{{ ageLine(pet) }}</p>
          </div>
        </div>
        <p v-if="pet.note" class="pets-note">{{ pet.note }}</p>
        <ContactChip :name="nameOf(owner)" @open="openContact(owner)" />
      </article>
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
import { speciesEmoji, speciesLabel } from '../utils/species-labels'
import { ageOn, parseCivilInput } from '../utils/prm-format'
import type { PRMPet } from '../types/prm'
import { APP_ID } from '../config'

/**
 * Every pet of the address book on one page.
 *
 * The module lists pets per contact only, so this page asks the module which
 * contacts have any state and reads their pets a few at a time. That is one
 * request per such contact: fine for a personal address book, and the first
 * thing to replace with a book-wide endpoint when the module grows one.
 */

const CONCURRENCY = 4

const { $gettext } = useGettext()
const router = useRouter()
const crm = useCRM()
const { book, books, peopleList, people, nameOf, ready, call, write } = useCRMBook()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const pets = ref<Array<{ pet: PRMPet; owner: string }>>([])
const species = ref<string[]>([])

const unavailable = computed(() => crm.available.value === false || !crm.userEnabled.value)

type Filter = 'all' | 'dog' | 'cat' | 'other' | 'gone'
const filter = ref<Filter>('all')
const filters = computed<Array<{ id: Filter; label: string }>>(() => [
  { id: 'all', label: $gettext('All') },
  { id: 'dog', label: $gettext('Dogs') },
  { id: 'cat', label: $gettext('Cats') },
  { id: 'other', label: $gettext('Others') },
  { id: 'gone', label: $gettext('In memoriam') }
])

const speciesOptions = computed(() =>
  species.value.length
    ? species.value
    : ['dog', 'cat', 'bird', 'fish', 'reptile', 'rabbit', 'rodent', 'horse', 'other']
)

const shown = computed(() =>
  pets.value
    .filter(({ pet }) => {
      switch (filter.value) {
        case 'gone':
          return !!pet.died
        case 'dog':
        case 'cat':
          return !pet.died && pet.species === filter.value
        case 'other':
          return !pet.died && pet.species !== 'dog' && pet.species !== 'cat'
        default:
          return true
      }
    })
    .sort(
      (a, b) => Number(!!a.pet.died) - Number(!!b.pet.died) || a.pet.name.localeCompare(b.pet.name)
    )
)

function ageLine(pet: PRMPet): string {
  const born = pet.born?.year ?? null
  const died = pet.died?.year ?? null
  if (pet.died) {
    return born
      ? `${born} – ${died ?? '?'}`
      : $gettext('Died in %{year}', { year: String(died ?? '?') })
  }
  const age = pet.born && ageOn(born, pet.born.month, pet.born.day, new Date())
  if (!born || age === null) return $gettext('Age unknown')
  return $gettext('Born in %{year} · %{age} years', { year: String(born), age: String(age) })
}

async function load(): Promise<void> {
  if (!book.value || unavailable.value) {
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [uids, catalogue] = await call((api) =>
      Promise.all([api.contacts(book.value), api.petSpecies()])
    )
    species.value = catalogue.map((s) => s.slug)
    const owners = uids.filter((uid) => people.value.has(uid))
    const out: Array<{ pet: PRMPet; owner: string }> = []
    for (let i = 0; i < owners.length; i += CONCURRENCY) {
      const batch = owners.slice(i, i + CONCURRENCY)
      const lists = await call((api) =>
        Promise.all(batch.map((uid) => api.listPets(book.value, uid)))
      )
      lists.forEach((list, k) => list.forEach((pet) => out.push({ pet, owner: batch[k] })))
    }
    pets.value = out
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

const form = reactive({ owner: '', name: '', species: 'dog', breed: '', born: '' })
const canCreate = computed(() => !!form.owner && !!form.name.trim())

async function create(): Promise<void> {
  if (!canCreate.value) return
  busy.value = true
  try {
    // Optional: an adopted animal often has no known birthday, and the
    // contact page's form is there for the finer cases (year unknown, died).
    const born = form.born ? parseCivilInput(form.born) : null
    await write((api) =>
      api.createPet(book.value, form.owner, {
        name: form.name.trim(),
        species: form.species,
        breed: form.breed.trim() || undefined,
        born
      })
    )
    form.name = ''
    form.breed = ''
    form.born = ''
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
.pets-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  padding: 0.75rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
}

.pets-grow {
  flex: 1 1 9rem;
}

.pets-born {
  max-width: 11rem;
}

.pets-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.pets-filter {
  padding: 0.3rem 0.8rem;
  border-radius: 999px;
  border: 1px solid var(--oc-role-outline-variant);
  background: var(--oc-role-surface);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  color: var(--oc-role-on-surface);
}

.pets-filter--active {
  background: var(--oc-role-on-surface);
  border-color: var(--oc-role-on-surface);
  color: var(--oc-role-surface);
}

.pets-count {
  margin-left: auto;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.pets-empty {
  color: var(--oc-role-on-surface-variant);
}

.pets-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: 0.75rem;
}

.pets-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
}

.pets-card--gone .pets-tile {
  filter: grayscale(1);
}

.pets-card-head {
  display: flex;
  gap: 0.75rem;
  width: 100%;
}

.pets-tile {
  width: 2.75rem;
  height: 2.75rem;
  flex: none;
  border-radius: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.4rem;
  background: var(--oc-role-surface-container-high);
}

.pets-card-main p {
  margin: 0;
}

.pets-name {
  font-size: 1rem;
  font-weight: 700;
}

.pets-memoriam {
  margin-left: 0.3rem;
  font-size: 0.7rem;
  font-weight: 700;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface-variant);
}

.pets-muted {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.pets-note {
  margin: 0;
  font-size: 0.85rem;
}
</style>
