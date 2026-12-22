<template>
  <div class="prm-debts">
    <!--
      One line per currency, and no grand total anywhere. This app has no
      exchange rates, so a single figure mixing euros and pounds would be a
      number that looks authoritative and is wrong.
    -->
    <ul v-if="balances.length" class="prm-balances">
      <li v-for="balance in balances" :key="balance.currency" class="prm-balance">
        <span class="prm-balance-net" :class="netClass(balance)">{{ netLabel(balance) }}</span>
        <span v-if="bothWays(balance)" class="prm-balance-detail">{{ detailLabel(balance) }}</span>
      </li>
    </ul>

    <form class="prm-debt-form" @submit.prevent="submit">
      <select
        v-model="form.direction"
        class="oc-text-input prm-direction"
        :aria-label="$gettext('Direction')"
      >
        <option value="they_owe">{{ $gettext('They owe me') }}</option>
        <option value="i_owe">{{ $gettext('I owe them') }}</option>
      </select>
      <input
        v-model="form.amount"
        type="text"
        inputmode="decimal"
        class="oc-text-input prm-amount"
        :placeholder="$gettext('Amount')"
        :aria-label="$gettext('Amount')"
      />
      <input
        v-model="form.currency"
        type="text"
        maxlength="3"
        class="oc-text-input prm-currency"
        :placeholder="$gettext('EUR')"
        :aria-label="$gettext('Currency')"
      />
      <input
        v-model="form.reason"
        type="text"
        class="oc-text-input prm-grow"
        :placeholder="$gettext('What it was for')"
        :aria-label="$gettext('Reason')"
      />
      <oc-button type="submit" appearance="filled" :disabled="busy">
        {{ editingId ? $gettext('Save') : $gettext('Add debt') }}
      </oc-button>
      <oc-button v-if="editingId" appearance="raw" @click="cancel">{{
        $gettext('Cancel')
      }}</oc-button>
      <p v-if="formError" class="prm-error">{{ formError }}</p>
    </form>

    <p v-if="!debts.length" class="prm-empty">{{ $gettext('Nothing owed either way.') }}</p>

    <ul v-else class="prm-list">
      <li
        v-for="debt in sorted"
        :key="debt.id"
        class="prm-debt"
        :class="{ 'prm-debt--settled': debt.status === 'settled' }"
      >
        <input
          type="checkbox"
          :checked="debt.status === 'settled'"
          :aria-label="$gettext('Mark as settled')"
          @change="emit('toggle', debt)"
        />
        <div class="prm-debt-text">
          <span class="prm-debt-amount" :class="directionClass(debt)">
            {{ amountOf(debt) }}
          </span>
          <span class="prm-debt-meta">{{ metaLabel(debt) }}</span>
        </div>
        <div class="prm-spacer" />
        <oc-button appearance="raw" :aria-label="$gettext('Edit')" @click="startEdit(debt)">
          <oc-icon name="edit" size="small" />
        </oc-button>
        <oc-button appearance="raw" :aria-label="$gettext('Delete')" @click="remove(debt)">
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
import { formatInstant } from '../utils/prm-format'
import type { DebtBalance, DebtDirection, DebtInput, PRMDebt } from '../types/prm'

const props = defineProps<{ debts: PRMDebt[]; balances: DebtBalance[]; busy?: boolean }>()
const emit = defineEmits<{
  add: [input: DebtInput]
  edit: [id: number, input: DebtInput]
  remove: [id: number]
  toggle: [debt: PRMDebt]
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
  direction: 'they_owe' as DebtDirection,
  amount: '',
  currency: 'EUR',
  reason: ''
})

/** Outstanding first: a settled debt is history, not a pending matter. */
const sorted = computed(() =>
  [...props.debts].sort((a, b) => {
    const openFirst = Number(a.status === 'settled') - Number(b.status === 'settled')
    return openFirst !== 0 ? openFirst : b.created_at - a.created_at
  })
)

function amountOf(debt: PRMDebt): string {
  return formatMoney(debt.amount, debt.currency, locale)
}

function directionLabel(debt: PRMDebt): string {
  return debt.direction === 'i_owe' ? $gettext('I owe them') : $gettext('They owe me')
}

function directionClass(debt: PRMDebt): string {
  return debt.direction === 'i_owe' ? 'prm-debt-amount--out' : 'prm-debt-amount--in'
}

/** Direction, the reason when there is one, and the day it was settled. */
function metaLabel(debt: PRMDebt): string {
  const parts = [directionLabel(debt)]
  if (debt.reason) parts.push(debt.reason)
  if (debt.settled_at) {
    parts.push($gettext('settled %{date}', { date: formatInstant(debt.settled_at, locale) }))
  }
  return parts.join(' · ')
}

/** Both sides owe something, so the net on its own would hide half the story. */
function bothWays(balance: DebtBalance): boolean {
  return balance.they_owe > 0 && balance.i_owe > 0
}

/**
 * The balance of one currency, as a sentence.
 *
 * A zero net is deliberately not called "settled" when both sides are
 * non-zero: "they owe me 50 and I owe them 50" is two open debts and two
 * conversations, not a clean slate.
 */
function netLabel(balance: DebtBalance): string {
  if (balance.net === 0) {
    return bothWays(balance)
      ? $gettext('Even in %{currency}, with debts open both ways', { currency: balance.currency })
      : $gettext('Nothing outstanding in %{currency}', { currency: balance.currency })
  }
  const amount = formatMoney(Math.abs(balance.net), balance.currency, locale)
  return balance.net > 0
    ? $gettext('%{amount} owed to me', { amount })
    : $gettext('%{amount} owed by me', { amount })
}

function detailLabel(balance: DebtBalance): string {
  return $gettext('%{theyOwe} to me, %{iOwe} by me', {
    theyOwe: formatMoney(balance.they_owe, balance.currency, locale),
    iOwe: formatMoney(balance.i_owe, balance.currency, locale)
  })
}

function netClass(balance: DebtBalance): string {
  if (balance.net === 0) return ''
  return balance.net > 0 ? 'prm-balance-net--in' : 'prm-balance-net--out'
}

function startEdit(debt: PRMDebt) {
  editingId.value = debt.id
  form.direction = debt.direction
  form.currency = debt.currency
  form.amount = moneyToInput(debt.amount, debt.currency)
  form.reason = debt.reason ?? ''
  formError.value = ''
}

function cancel() {
  editingId.value = null
  form.direction = 'they_owe'
  form.amount = ''
  form.currency = 'EUR'
  form.reason = ''
  formError.value = ''
}

function submit() {
  const currency = form.currency.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) {
    formError.value = $gettext('A debt needs a three letter currency code, such as EUR.')
    return
  }
  // Zero is refused as well as nothing typed: a debt of nothing is not a debt,
  // and the backend rejects it too.
  const amount = parseMoney(form.amount, currency, locale)
  if (amount === null || amount <= 0) {
    formError.value = $gettext('Enter an amount greater than zero.')
    return
  }

  // Settled or not is the checkbox's business, not this form's, but the
  // endpoint replaces the row: omitting it reopened a debt that had been paid
  // and erased the day it was paid with it (#234).
  const current = props.debts.find((d) => d.id === editingId.value)
  const input: DebtInput = {
    direction: form.direction,
    amount,
    currency,
    reason: form.reason.trim(),
    ...(current ? { status: current.status } : {})
  }
  if (editingId.value !== null) emit('edit', editingId.value, input)
  else emit('add', input)
  cancel()
}

async function remove(debt: PRMDebt) {
  const confirmed = await askConfirm(
    $gettext('Delete the debt of %{amount}?', { amount: amountOf(debt) })
  )
  if (!confirmed) return
  emit('remove', debt.id)
}
</script>

<style scoped>
.prm-balances {
  list-style: none;
  margin: 0 0 1rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 4px;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.prm-balance {
  display: flex;
  flex-direction: column;
}

.prm-balance-net {
  font-weight: 600;
  font-size: 0.9rem;
  font-variant-numeric: tabular-nums;
}

.prm-balance-net--in {
  color: var(--oc-role-tertiary);
}

.prm-balance-net--out {
  color: var(--oc-role-error);
}

.prm-balance-detail {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.prm-debt-form {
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

.prm-direction {
  max-width: 9rem;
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

.prm-debt {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  font-size: 0.9rem;
}

.prm-debt:last-child {
  border-bottom: none;
}

.prm-debt--settled .prm-debt-amount {
  text-decoration: line-through;
  color: var(--oc-role-on-surface-variant);
}

.prm-debt-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.prm-debt-amount {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.prm-debt-amount--in {
  color: var(--oc-role-tertiary);
}

.prm-debt-amount--out {
  color: var(--oc-role-error);
}

.prm-debt--settled .prm-debt-amount--in,
.prm-debt--settled .prm-debt-amount--out {
  color: var(--oc-role-on-surface-variant);
}

.prm-debt-meta {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  word-break: break-word;
}

.prm-spacer {
  flex: 1;
}
</style>
