<template>
  <section class="ml-card">
    <h2 class="ml-section">{{ $gettext('Phone app') }}</h2>

    <p class="ml-explain">
      {{
        $gettext(
          'The phone app reads these contacts and their relationship state, and keeps working offline. It connects with a code this screen creates.'
        )
      }}
    </p>

    <!-- The phone refuses a code for a plain http:// server, so an app served
         over one can only produce a code its user will be told is invalid. -->
    <p v-if="!link.secure" class="ml-warn">
      {{
        $gettext(
          'This app is not being served over HTTPS, so the phone will refuse the code: it carries a password that would travel in clear text.'
        )
      }}
    </p>

    <template v-else>
      <p v-if="link.code.value === null" class="ml-hint">
        {{
          $gettext(
            'The code is an app password for this whole account. Anybody who reads it has the account until it is revoked, so create it when the phone is in your hand.'
          )
        }}
      </p>

      <div v-if="link.code.value === null" class="ml-row">
        <oc-button :disabled="link.creating.value" @click="create">
          {{ $gettext('Create a connection code') }}
        </oc-button>
        <oc-spinner v-if="link.creating.value" size="small" />
      </div>

      <div v-else class="ml-code">
        <img v-if="qr" class="ml-qr" :src="qr" :alt="$gettext('QR code with the connection')" />
        <p v-else class="ml-hint">
          {{ $gettext('The code is too long for a QR. Paste the text below into the phone.') }}
        </p>

        <p class="ml-explain">{{ scanSentence }}</p>

        <label class="ml-field">
          <span class="ml-field-label">{{ $gettext('Or paste this into the phone') }}</span>
          <textarea
            ref="codeField"
            class="ml-code-text"
            readonly
            rows="3"
            :value="link.code.value"
            @focus="selectAll"
          ></textarea>
        </label>

        <div class="ml-row">
          <oc-button :disabled="copying" @click="copy">
            {{ copied ? $gettext('Copied') : $gettext('Copy the code') }}
          </oc-button>
          <oc-button appearance="raw" @click="link.forget()">
            {{ $gettext('Hide it') }}
          </oc-button>
        </div>

        <p class="ml-hint">
          {{
            $gettext(
              'Hiding it only clears the screen. The phone stays connected, and what cuts it off is Revoke, below.'
            )
          }}
        </p>
      </div>
    </template>

    <h3 class="ml-subsection">{{ $gettext('Connected phones') }}</h3>
    <oc-spinner v-if="link.loading.value" size="small" />
    <p v-else-if="!link.paired.value.length" class="ml-hint">
      {{ $gettext('No phone is connected to this account.') }}
    </p>
    <ul v-else class="ml-list">
      <li v-for="phone in link.paired.value" :key="phone.id" class="ml-item">
        <span class="ml-item-text">{{ phoneSentence(phone) }}</span>
        <oc-button
          appearance="raw"
          class="ml-revoke"
          :disabled="link.revoking.value === phone.id"
          @click="askRevoke(phone)"
        >
          {{ $gettext('Revoke') }}
        </oc-button>
      </li>
    </ul>

    <p v-if="errorMessage" class="ml-error" role="alert">{{ errorMessage }}</p>

    <confirm-dialog
      v-if="confirmation"
      :confirmation="confirmation"
      @confirm="acceptConfirm"
      @cancel="declineConfirm"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { Byte, Encoder } from '@nuintun/qrcode'

import { useMobileLink, type PairedPhone } from '../composables/useMobileLink'
import { useConfirm } from '../composables/useConfirm'
import { cardDAVMessage } from '../utils/carddav-error'
import ConfirmDialog from './ConfirmDialog.vue'

const { $gettext, $ngettext, interpolate, current } = useGettext()
const link = useMobileLink()
const { pending: confirmation, ask, accept: acceptConfirm, decline: declineConfirm } = useConfirm()

const codeField = ref<HTMLTextAreaElement | null>(null)
const copying = ref(false)
const copied = ref(false)

const errorMessage = computed(() =>
  link.error.value ? cardDAVMessage(link.error.value, $gettext) : ''
)

/**
 * The QR, as a data URL.
 *
 * Level M rather than H: the code is around 350 bytes, and the difference
 * between the two is a symbol dense enough that a phone camera starts failing
 * on it. This is scanned from a screen a few centimetres away, not off a
 * crumpled label.
 *
 * A code too long to fit in any symbol is not an error worth showing: the text
 * below it works, so the QR is simply absent.
 */
const qr = computed(() => {
  const code = link.code.value
  if (!code) return ''
  try {
    return new Encoder({ level: 'M' }).encode(new Byte(code)).toDataURL(5, { margin: 20 })
  } catch (err) {
    console.error('[mobile-link] the connection did not fit in a QR', err)
    return ''
  }
})

/** What the code covers and until when, in one sentence rather than a table. */
const scanSentence = computed(() => {
  const books = $ngettext(
    'Scan it with the phone app. It carries 1 address book.',
    'Scan it with the phone app. It carries %{n} address books.',
    link.bookCount.value,
    { n: String(link.bookCount.value) }
  )
  const expires = link.expiresAt.value
  if (!expires) return books
  const at = new Date(expires)
  if (Number.isNaN(at.getTime())) return books
  return `${books} ${interpolate($gettext('The connection expires on %{date}.'), {
    date: at.toLocaleDateString(current)
  })}`
})

function phoneSentence(phone: PairedPhone): string {
  const created = new Date(phone.created)
  const connected = Number.isNaN(created.getTime())
    ? $gettext('Connected')
    : interpolate($gettext('Connected on %{date}'), { date: created.toLocaleDateString(current) })
  if (phone.expired) return `${connected} - ${$gettext('expired')}`
  const expires = new Date(phone.expires)
  if (Number.isNaN(expires.getTime())) return connected
  return `${connected} - ${interpolate($gettext('expires on %{date}'), {
    date: expires.toLocaleDateString(current)
  })}`
}

async function create(): Promise<void> {
  copied.value = false
  await link.create()
}

function selectAll(): void {
  codeField.value?.select()
}

/**
 * Copy to the clipboard, falling back to selecting the text.
 *
 * The clipboard API is unavailable on an insecure origin and can be refused by
 * permission, and this is the one value a user cannot retype from memory, so a
 * silent failure would be a dead end.
 */
async function copy(): Promise<void> {
  const code = link.code.value
  if (!code) return
  copying.value = true
  try {
    await navigator.clipboard.writeText(code)
    copied.value = true
  } catch {
    selectAll()
  } finally {
    copying.value = false
  }
}

async function askRevoke(phone: PairedPhone): Promise<void> {
  const confirmed = await ask({
    question: $gettext('Disconnect this phone?'),
    detail: $gettext(
      'The app on it stops syncing at its next attempt and the contacts already downloaded stay on the device. Connecting it again needs a new code.'
    ),
    confirmText: $gettext('Revoke')
  })
  if (!confirmed) return
  await link.revoke(phone.id)
}

onMounted(() => {
  void link.load()
})

defineExpose({ qr, scanSentence, phoneSentence })
</script>

<style scoped>
.ml-card {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-small);
  max-width: 40rem;
}

.ml-section {
  margin: 0;
  font-size: var(--oc-font-size-medium);
}

.ml-subsection {
  margin: var(--oc-space-small) 0 0;
  font-size: var(--oc-font-size-small);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--oc-role-on-surface-variant);
}

.ml-explain,
.ml-hint {
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.ml-row {
  display: flex;
  align-items: center;
  gap: var(--oc-space-xsmall);
  flex-wrap: wrap;
}

.ml-code {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-small);
}

.ml-qr {
  /* Pixel art: scaling a QR smoothly is how a scanner stops reading it. */
  image-rendering: pixelated;
  align-self: flex-start;
  max-width: 100%;
  background: #fff;
  padding: var(--oc-space-xsmall);
  border-radius: 4px;
}

.ml-field {
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.ml-field-label {
  font-size: var(--oc-font-size-small);
  color: var(--oc-role-on-surface-variant);
}

.ml-code-text {
  width: 100%;
  font-family: monospace;
  font-size: var(--oc-font-size-small);
  word-break: break-all;
  resize: vertical;
}

.ml-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--oc-space-xsmall);
}

.ml-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--oc-space-small);
  font-size: var(--oc-font-size-small);
}

.ml-revoke {
  color: var(--oc-color-swatch-danger-default);
}

.ml-warn {
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-color-swatch-warning-default);
}

.ml-error {
  margin: 0;
  font-size: var(--oc-font-size-small);
  color: var(--oc-color-swatch-danger-default);
}
</style>
