<template>
  <div class="prm-belongings">
    <oc-spinner v-if="loading && !loaded" :aria-label="$gettext('Loading')" />

    <template v-else>
      <!--
        Three sections rather than three tabs. The panel already has seven
        tabs, and these are read together: what could I give them, what do we
        owe each other, who lives with them.
      -->
      <section
        v-for="section in sections"
        :key="section.id"
        class="prm-section"
        :class="{ 'prm-section--open': open[section.id] }"
      >
        <h3 class="prm-section-heading">
          <button
            type="button"
            class="prm-section-toggle"
            :aria-expanded="open[section.id]"
            @click="open[section.id] = !open[section.id]"
          >
            <oc-icon
              :name="open[section.id] ? 'arrow-down-s' : 'arrow-right-s'"
              size="small"
              fill-type="line"
            />
            <span class="prm-section-title">{{ section.label }}</span>
            <span v-if="section.count" class="prm-section-count">{{ section.count }}</span>
          </button>
        </h3>

        <div v-show="open[section.id]" class="prm-section-body">
          <PRMGifts
            v-if="section.id === 'gifts'"
            :gifts="gifts"
            :busy="busy"
            @add="(input) => emit('add-gift', input)"
            @edit="(id, input) => emit('edit-gift', id, input)"
            @remove="(id) => emit('remove-gift', id)"
          />
          <PRMDebts
            v-else-if="section.id === 'debts'"
            :debts="debts"
            :balances="balances"
            :busy="busy"
            @add="(input) => emit('add-debt', input)"
            @edit="(id, input) => emit('edit-debt', id, input)"
            @remove="(id) => emit('remove-debt', id)"
            @toggle="(debt) => emit('toggle-debt', debt)"
          />
          <PRMPets
            v-else
            :pets="pets"
            :species="species"
            :busy="busy"
            @add="(input) => emit('add-pet', input)"
            @edit="(id, input) => emit('edit-pet', id, input)"
            @remove="(id) => emit('remove-pet', id)"
          />
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive } from 'vue'
import { useGettext } from 'vue3-gettext'

import PRMDebts from './PRMDebts.vue'
import PRMGifts from './PRMGifts.vue'
import PRMPets from './PRMPets.vue'
import type {
  DebtBalance,
  DebtInput,
  GiftInput,
  PetInput,
  PetSpecies,
  PRMDebt,
  PRMGift,
  PRMPet
} from '../types/prm'

const props = defineProps<{
  gifts: PRMGift[]
  debts: PRMDebt[]
  balances: DebtBalance[]
  pets: PRMPet[]
  species: PetSpecies[]
  loading?: boolean
  loaded?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{
  'add-gift': [input: GiftInput]
  'edit-gift': [id: number, input: GiftInput]
  'remove-gift': [id: number]
  'add-debt': [input: DebtInput]
  'edit-debt': [id: number, input: DebtInput]
  'remove-debt': [id: number]
  'toggle-debt': [debt: PRMDebt]
  'add-pet': [input: PetInput]
  'edit-pet': [id: number, input: PetInput]
  'remove-pet': [id: number]
}>()

const { $gettext } = useGettext()

type SectionId = 'gifts' | 'debts' | 'pets'

/**
 * Gifts open by default, the other two closed.
 *
 * Reaching the pets means scrolling past the first two, which is the accepted
 * cost of one tab instead of three. Opening only the first keeps that scroll
 * short: a contact with nothing recorded shows three headings rather than
 * three empty forms.
 */
const open = reactive<Record<SectionId, boolean>>({ gifts: true, debts: false, pets: false })

/** Outstanding debts only: a settled one is history and not worth a badge. */
const openDebtCount = computed(() => props.debts.filter((d) => d.status !== 'settled').length)

/** Pending ideas only, which is the number the summary counts as well. */
const giftIdeaCount = computed(() => props.gifts.filter((g) => g.status === 'idea').length)

const sections = computed<Array<{ id: SectionId; label: string; count: number }>>(() => [
  { id: 'gifts', label: $gettext('Gifts'), count: giftIdeaCount.value },
  { id: 'debts', label: $gettext('Debts'), count: openDebtCount.value },
  { id: 'pets', label: $gettext('Pets'), count: props.pets.length }
])
</script>

<style scoped>
.prm-belongings {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.prm-section {
  border-bottom: 1px solid var(--oc-color-border);
  padding-bottom: 0.5rem;
}

.prm-section:last-child {
  border-bottom: none;
}

.prm-section-heading {
  margin: 0;
  font-size: 1rem;
}

.prm-section-toggle {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
  padding: 0.4rem 0;
  background: none;
  border: none;
  cursor: pointer;
  color: inherit;
  font: inherit;
  text-align: left;
}

.prm-section-title {
  font-weight: 600;
}

.prm-section-count {
  font-size: 0.75rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: var(--oc-color-background-highlight);
  color: var(--oc-color-text-muted);
}

.prm-section-body {
  padding: 0.25rem 0 0.5rem;
}
</style>
