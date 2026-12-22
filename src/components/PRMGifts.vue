<template>
  <div class="prm-gifts">
    <form class="prm-gift-form" @submit.prevent="submit">
      <input
        v-model="form.name"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('A gift, or an idea for one')"
        :aria-label="$gettext('Gift')"
      />
      <select v-model="form.status" class="oc-text-input prm-status" :aria-label="$gettext('Kind')">
        <option value="idea">{{ $gettext('Idea') }}</option>
        <option value="given">{{ $gettext('Given') }}</option>
        <option value="received">{{ $gettext('Received') }}</option>
      </select>
      <input
        v-model="form.occasion"
        type="text"
        class="oc-text-input prm-occasion"
        :placeholder="$gettext('Occasion')"
        :aria-label="$gettext('Occasion')"
      />
      <input
        v-model="form.amount"
        type="text"
        inputmode="decimal"
        class="oc-text-input prm-amount"
        :placeholder="$gettext('Price')"
        :aria-label="$gettext('Price')"
      />
      <input
        v-model="form.currency"
        type="text"
        maxlength="3"
        class="oc-text-input prm-currency"
        :placeholder="$gettext('EUR')"
        :aria-label="$gettext('Currency')"
      />
      <oc-button type="submit" appearance="filled" :disabled="!form.name.trim() || busy">
        {{ editingId ? $gettext('Save') : $gettext('Add gift') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
      <p v-if="formError" class="prm-error">{{ formError }}</p>
    </form>

    <p v-if="!gifts.length" class="prm-empty">{{ $gettext('No gifts or ideas yet.') }}</p>

    <ul v-else class="prm-list">
      <li
        v-for="gift in sorted"
        :key="gift.id"
        class="prm-gift"
        :class="{ 'prm-gift--done': gift.status !== 'idea' }"
      >
        <oc-icon :name="iconFor(gift.status)" size="small" />
        <div class="prm-gift-text">
          <span class="prm-gift-name">{{ gift.name }}</span>
          <span class="prm-gift-meta">{{ metaLabel(gift) }}</span>
        </div>
        <div class="prm-spacer" />
        <span v-if="priceOf(gift)" class="prm-gift-price">{{ priceOf(gift) }}</span>
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(gift)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(gift)">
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

import { formatMoney, moneyToInput, parseMoney } from '../utils/money'
import type { GiftInput, GiftStatus, PRMGift } from '../types/prm'

const props = defineProps<{ gifts: PRMGift[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: GiftInput]
  edit: [id: number, input: GiftInput]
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
const form = reactive({
  name: '',
  occasion: '',
  status: 'idea' as GiftStatus,
  amount: '',
  currency: ''
})

/**
 * Ideas first, because the list is read when deciding what to give; within a
 * group, the newest first. The backend already orders it this way, and sorting
 * again here keeps the rows still while a reload is in flight.
 */
const sorted = computed(() =>
  [...props.gifts].sort((a, b) => {
    const ideaFirst = Number(b.status === 'idea') - Number(a.status === 'idea')
    return ideaFirst !== 0 ? ideaFirst : b.created_at - a.created_at
  })
)

function statusLabel(status: GiftStatus): string {
  if (status === 'idea') return $gettext('Idea')
  if (status === 'given') return $gettext('Given')
  if (status === 'received') return $gettext('Received')
  // A status a newer backend introduced is shown as itself: readable and
  // deletable beats a blank the user cannot act on.
  return status
}

function iconFor(status: GiftStatus): string {
  if (status === 'idea') return 'lightbulb'
  if (status === 'received') return 'inbox-archive'
  return 'gift'
}

/** Status, and the occasion when there is one, as one quiet line. */
function metaLabel(gift: PRMGift): string {
  const status = statusLabel(gift.status)
  return gift.occasion ? `${status} · ${gift.occasion}` : status
}

/** The stored price, in the reader's locale. Empty when there is none. */
function priceOf(gift: PRMGift): string {
  return formatMoney(gift.amount, gift.currency, locale)
}

function startEdit(gift: PRMGift) {
  editingId.value = gift.id
  form.name = gift.name
  form.occasion = gift.occasion ?? ''
  form.status = gift.status
  form.currency = gift.currency ?? ''
  form.amount = gift.amount === null ? '' : moneyToInput(gift.amount, gift.currency ?? 'EUR')
  formError.value = ''
}

function cancel() {
  editingId.value = null
  form.name = ''
  form.occasion = ''
  form.status = 'idea'
  form.amount = ''
  form.currency = ''
  formError.value = ''
}

function submit() {
  const name = form.name.trim()
  if (!name) return

  const typed = form.amount.trim()
  const currency = form.currency.trim().toUpperCase()
  let amount: number | null = null

  if (typed !== '') {
    // A price has to say what it is a price in, which the backend enforces as
    // well; checking here turns a 400 into a sentence the user can act on.
    if (!/^[A-Z]{3}$/.test(currency)) {
      formError.value = $gettext('A price needs a three letter currency code, such as EUR.')
      return
    }
    const parsed = parseMoney(typed, currency, locale)
    if (parsed === null || parsed < 0) {
      formError.value = $gettext('That price is not an amount.')
      return
    }
    amount = parsed
  }

  const current = props.gifts.find((g) => g.id === editingId.value)
  const input: GiftInput = {
    name,
    occasion: form.occasion.trim(),
    status: form.status,
    amount,
    // The currency only travels with an amount: alone, the backend clears it,
    // so sending it would be a field that silently disappears.
    currency: amount === null ? '' : currency,
    // Same reasoning, for a field this form does not show at all (#234).
    ...(current ? { note: current.note ?? '' } : {})
  }
  if (editingId.value !== null) emit('edit', editingId.value, input)
  else emit('add', input)
  cancel()
}

async function remove(gift: PRMGift) {
  if (!(await askConfirm($gettext('Delete the gift "%{name}"?', { name: gift.name })))) return
  emit('remove', gift.id)
}
</script>

<style scoped>
.prm-gift-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.prm-grow {
  flex: 1;
  min-width: 12rem;
}

.prm-status {
  max-width: 8rem;
}

.prm-occasion {
  max-width: 10rem;
}

.prm-amount {
  max-width: 7rem;
}

.prm-currency {
  max-width: 5rem;
  text-transform: uppercase;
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

.prm-gift {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  font-size: 0.9rem;
}

.prm-gift:last-child {
  border-bottom: none;
}

.prm-gift--done .prm-gift-name {
  color: var(--oc-role-on-surface-variant);
}

.prm-gift-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.prm-gift-name {
  word-break: break-word;
}

.prm-gift-meta {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-gift-price {
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.prm-spacer {
  flex: 1;
}
</style>
