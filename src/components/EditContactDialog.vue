<template>
  <oc-modal
    :title="$gettext('Edit contact')"
    :button-confirm-text="saving ? $gettext('Saving…') : $gettext('Save')"
    :button-confirm-disabled="saving"
    show-cancel-action
    @cancel="$emit('close')"
    @confirm="save"
  >
    <template #content>
      <div class="edit-form">
        <!-- Photo -->
        <div class="edit-avatar-row">
          <avatar-upload v-model="form.photoUrl" :display-name="form.displayName || '?'" />
        </div>

        <!-- Name -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Name') }}</legend>
          <div class="edit-row edit-row-2">
            <div class="edit-field">
              <label :for="`${fieldId}-firstName`">{{ $gettext('First name') }}</label>
              <input
                :id="`${fieldId}-firstName`"
                v-model="form.firstName"
                type="text"
                class="oc-text-input"
              />
            </div>
            <div class="edit-field">
              <label :for="`${fieldId}-lastName`">{{ $gettext('Last name') }}</label>
              <input
                :id="`${fieldId}-lastName`"
                v-model="form.lastName"
                type="text"
                class="oc-text-input"
              />
            </div>
          </div>
          <div class="edit-row edit-row-2">
            <div class="edit-field">
              <label :for="`${fieldId}-displayName`">{{ $gettext('Display name') }}</label>
              <input
                :id="`${fieldId}-displayName`"
                v-model="form.displayName"
                type="text"
                class="oc-text-input"
              />
            </div>
            <div class="edit-field">
              <label :for="`${fieldId}-nickname`">{{ $gettext('Nickname') }}</label>
              <input
                :id="`${fieldId}-nickname`"
                v-model="form.nickname"
                type="text"
                class="oc-text-input"
              />
            </div>
          </div>
        </fieldset>

        <!-- Organisation -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Organisation') }}</legend>
          <div class="edit-row edit-row-2">
            <div class="edit-field">
              <label :for="`${fieldId}-organization`">{{ $gettext('Organisation') }}</label>
              <input
                :id="`${fieldId}-organization`"
                v-model="form.organization"
                type="text"
                class="oc-text-input"
              />
            </div>
            <div class="edit-field">
              <label :for="`${fieldId}-title`">{{ $gettext('Title') }}</label>
              <input
                :id="`${fieldId}-title`"
                v-model="form.title"
                type="text"
                class="oc-text-input"
              />
            </div>
          </div>
        </fieldset>

        <!-- Emails -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Emails') }}</legend>
          <div v-for="(email, i) in form.emails" :key="i" class="edit-row edit-row-dynamic">
            <select v-model="email.type" class="oc-select edit-type-select">
              <option value="INTERNET">{{ $gettext('Email') }}</option>
              <option value="WORK">{{ $gettext('Work') }}</option>
              <option value="HOME">{{ $gettext('Home') }}</option>
            </select>
            <input
              v-model="email.value"
              type="email"
              class="oc-text-input edit-grow"
              :placeholder="$gettext('Email address')"
            />
            <oc-button appearance="raw" class="edit-remove-btn" @click="form.emails.splice(i, 1)">
              <oc-icon name="close" size="small" />
            </oc-button>
          </div>
          <oc-button
            appearance="outline"
            size="small"
            @click="form.emails.push({ value: '', type: 'INTERNET' })"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add email') }}
          </oc-button>
        </fieldset>

        <!-- Phones -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Phones') }}</legend>
          <div v-for="(phone, i) in form.phones" :key="i" class="edit-row edit-row-dynamic">
            <select v-model="phone.type" class="oc-select edit-type-select">
              <option value="CELL">{{ $gettext('Mobile') }}</option>
              <option value="WORK">{{ $gettext('Work') }}</option>
              <option value="HOME">{{ $gettext('Home') }}</option>
              <option value="FAX">{{ $gettext('Fax') }}</option>
            </select>
            <input
              v-model="phone.value"
              type="tel"
              class="oc-text-input edit-grow"
              :placeholder="$gettext('Phone number')"
            />
            <oc-button appearance="raw" class="edit-remove-btn" @click="form.phones.splice(i, 1)">
              <oc-icon name="close" size="small" />
            </oc-button>
          </div>
          <oc-button
            appearance="outline"
            size="small"
            @click="form.phones.push({ value: '', type: 'CELL' })"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add phone') }}
          </oc-button>
        </fieldset>

        <!-- Addresses -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Addresses') }}</legend>
          <div v-for="(addr, i) in form.addresses" :key="i" class="edit-address-block">
            <div class="edit-address-header">
              <select v-model="addr.type" class="oc-select edit-type-select">
                <option value="HOME">{{ $gettext('Home') }}</option>
                <option value="WORK">{{ $gettext('Work') }}</option>
              </select>
              <oc-button
                appearance="raw"
                class="edit-remove-btn"
                @click="form.addresses.splice(i, 1)"
              >
                <oc-icon name="close" size="small" />
              </oc-button>
            </div>
            <input
              v-model="addr.street"
              type="text"
              class="oc-text-input"
              :placeholder="$gettext('Street')"
            />
            <div class="edit-row edit-row-2">
              <input
                v-model="addr.postalCode"
                type="text"
                class="oc-text-input"
                :placeholder="$gettext('Postal code')"
              />
              <input
                v-model="addr.city"
                type="text"
                class="oc-text-input"
                :placeholder="$gettext('City')"
              />
            </div>
            <div class="edit-row edit-row-2">
              <input
                v-model="addr.region"
                type="text"
                class="oc-text-input"
                :placeholder="$gettext('Region')"
              />
              <input
                v-model="addr.country"
                type="text"
                class="oc-text-input"
                :placeholder="$gettext('Country')"
              />
            </div>
          </div>
          <oc-button
            appearance="outline"
            size="small"
            @click="form.addresses.push({ type: 'HOME' })"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add address') }}
          </oc-button>
        </fieldset>

        <!-- Groups -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('Groups') }}</legend>
          <datalist id="known-groups-edit">
            <option v-for="g in knownGroups" :key="g" :value="g" />
          </datalist>
          <div
            v-for="(cat, i) in form.categories"
            :key="i"
            class="edit-row edit-row-dynamic"
            style="margin-top: 0.5rem"
          >
            <input
              v-model="form.categories[i]"
              type="text"
              list="known-groups-edit"
              class="oc-text-input edit-grow"
              :placeholder="$gettext('Group name')"
            />
            <oc-button
              appearance="raw"
              class="edit-remove-btn"
              @click="form.categories.splice(i, 1)"
            >
              <oc-icon name="close" size="small" />
            </oc-button>
          </div>
          <oc-button
            appearance="outline"
            size="small"
            style="margin-top: 0.5rem"
            @click="form.categories.push('')"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add group') }}
          </oc-button>
        </fieldset>

        <!-- More -->
        <fieldset class="edit-section">
          <legend class="edit-section-title">{{ $gettext('More') }}</legend>
          <div class="edit-field" style="margin-top: 0.5rem">
            <label :for="`${fieldId}-birthday`">{{ $gettext('Birthday') }}</label>
            <input
              :id="`${fieldId}-birthday`"
              v-model="form.birthday"
              type="date"
              class="oc-text-input"
              style="max-width: 14rem"
            />
            <label v-if="form.birthday" class="edit-check">
              <input v-model="form.unknownYear" type="checkbox" />
              {{ $gettext('Year unknown') }}
            </label>
          </div>
          <div
            v-for="(site, i) in form.websites"
            :key="i"
            class="edit-row edit-row-dynamic"
            style="margin-top: 0.5rem"
          >
            <select v-model="site.type" class="oc-select edit-type-select">
              <option value="">{{ $gettext('Website') }}</option>
              <option value="HOME">{{ $gettext('Home') }}</option>
              <option value="WORK">{{ $gettext('Work') }}</option>
              <!-- A type this app does not offer stays selectable, so opening the editor does not silently relabel it (#268). -->
              <option v-if="site.type && !['HOME', 'WORK'].includes(site.type)" :value="site.type">
                {{ site.type }}
              </option>
            </select>
            <input
              v-model="site.value"
              type="url"
              class="oc-text-input edit-grow"
              :placeholder="$gettext('https://…')"
            />
            <oc-button appearance="raw" class="edit-remove-btn" @click="form.websites.splice(i, 1)">
              <oc-icon name="close" size="small" />
            </oc-button>
          </div>
          <oc-button
            appearance="outline"
            size="small"
            style="margin-top: 0.5rem"
            @click="form.websites.push({ value: '', type: '' })"
          >
            <oc-icon name="add" size="small" />
            {{ $gettext('Add website') }}
          </oc-button>
          <div class="edit-field" style="margin-top: 0.5rem">
            <label :for="`${fieldId}-note`">{{ $gettext('Notes') }}</label>
            <textarea :id="`${fieldId}-note`" v-model="form.note" class="oc-textarea" rows="3" />
          </div>
        </fieldset>

        <p v-if="saveError" class="edit-error">{{ saveError }}</p>
        <button v-if="conflict" class="reload-btn" :disabled="saving" @click="reloadAfterConflict">
          {{ $gettext('Reload contacts') }}
        </button>
      </div>
    </template>
  </oc-modal>
</template>

<script setup lang="ts">
import { ref, reactive, watch, useId } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useCardDAV } from '../composables/useCardDAV'
import { useContactStore } from '../composables/useContactStore'
import { contactToVCard, withoutPhotos } from '../utils/vcard-builder'
import { cardDAVMessage } from '../utils/carddav-error'
import { addressHasContent } from '../utils/contact-address'
import type {
  Contact,
  ContactAddress,
  ContactEmail,
  ContactPhone,
  ContactWebsite
} from '../types/contact'
import AvatarUpload from './AvatarUpload.vue'

const props = defineProps<{ contact: Contact }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', contact: Contact): void }>()

const { $gettext } = useGettext()

// Every field needs an id its label can point at. Derived per instance rather
// than hardcoded, because two dialogs can be mounted at once and a duplicate id
// makes the second label point at the first dialog's input.
const fieldId = useId()
const { updateContact, loadContacts, ContactConflictError } = useCardDAV()
const { contacts, knownGroups, setContacts } = useContactStore()

const saving = ref(false)
const saveError = ref('')
const conflict = ref(false)

// Convert birthday from YYYYMMDD to YYYY-MM-DD for <input type="date">
function toDateInput(bday?: string): string {
  if (!bday) return ''
  const yearless = /^--(\d{2})-?(\d{2})$/.exec(bday)
  // A date input cannot say "no year", so it is shown with a stand-in one and
  // the checkbox carries the meaning; without this the field rendered blank
  // for a contact who has a birthday, and the value was lost the moment the
  // field was touched (#244).
  if (yearless) return `${new Date().getFullYear()}-${yearless[1]}-${yearless[2]}`
  const b = bday.replace(/-/g, '')
  // Eight digits, not eight characters: BDAY is allowed to carry free text, and
  // the old length check cut `san juan` into `san -ju-an` on a save that was
  // not even meant to touch the field (#245).
  if (/^\d{8}$/.test(b)) return `${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}`
  return bday
}

/** The birthday as it goes back into the card: `--MMDD` when the year is not known. */
function birthdayOut(value: string, unknownYear: boolean): string | undefined {
  if (!value) return undefined
  if (!unknownYear) return value
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  // Ticked with something the date input never produced: keep what is there
  // rather than invent a shape for it.
  return date ? `--${date[2]}${date[3]}` : value
}

const form = reactive({
  firstName: props.contact.firstName ?? '',
  lastName: props.contact.lastName ?? '',
  displayName: props.contact.displayName,
  nickname: props.contact.nickname ?? '',
  organization: props.contact.organization ?? '',
  title: props.contact.title ?? '',
  emails: props.contact.emails.map((e) => ({ ...e })) as ContactEmail[],
  phones: props.contact.phones.map((p) => ({ ...p })) as ContactPhone[],
  addresses: props.contact.addresses.map((a) => ({ ...a })) as ContactAddress[],
  birthday: toDateInput(props.contact.birthday),
  unknownYear: props.contact.birthday?.startsWith('--') ?? false,
  websites: (props.contact.websites ?? []).map((w) => ({ ...w })) as ContactWebsite[],
  categories: (props.contact.categories ?? []).map((c) => c),
  note: props.contact.note ?? '',
  photoUrl: props.contact.photoUrl ?? ''
})

// The dialog is opened for exactly one contact. The detail view behind it is
// reused when the route points at another contact (browser back/forward), so
// props.contact can change underneath the open form: the fields would then be
// saved into the OTHER contact's href. Close instead - the edit no longer
// matches what is on screen.
const openedUid = props.contact.uid

/** Whether the form had a picture to show when it opened. See `save`. */
const openedWithPhoto = Boolean(props.contact.photoUrl)
watch(
  () => props.contact.uid,
  (uid) => {
    if (uid !== openedUid) emit('close')
  }
)

async function save() {
  saving.value = true
  saveError.value = ''
  conflict.value = false

  // Derive display name if empty
  const displayName =
    form.displayName.trim() ||
    [form.firstName, form.lastName].filter(Boolean).join(' ') ||
    form.organization.trim() ||
    form.emails[0]?.value.trim() ||
    $gettext('Unknown')

  const updated: Contact = {
    ...props.contact,
    firstName: form.firstName.trim() || undefined,
    lastName: form.lastName.trim() || undefined,
    displayName,
    nickname: form.nickname.trim() || undefined,
    organization: form.organization.trim() || undefined,
    title: form.title.trim() || undefined,
    emails: form.emails.filter((e) => e.value.trim()),
    phones: form.phones.filter((p) => p.value.trim()),
    // Every component, not the five this used to list: a post office box or a
    // flat number is an address, and the editor shows no address fields at
    // all, so dropping them here deleted data the user never saw (#218).
    addresses: form.addresses.filter(addressHasContent),
    birthday: birthdayOut(form.birthday, form.unknownYear),
    websites: form.websites
      .map((w) => ({ ...w, value: w.value.trim(), type: w.type?.trim() || undefined }))
      .filter((w) => w.value),
    categories: form.categories.map((c) => c.trim()).filter(Boolean) || undefined,
    note: form.note.trim() || undefined,
    photoUrl: form.photoUrl || undefined
  }

  // Taking the picture off has to take the preserved ones with it, or the one
  // the app never showed becomes the one it shows next. But an empty field is
  // only a removal when there was something in it to remove: a photo the
  // parser declines to model (a URL, a second one, base64 it could not read)
  // leaves the field empty from the start, so treating that as a removal made
  // the save delete a picture the user was never shown and never touched.
  const toSave = updated.photoUrl || !openedWithPhoto ? updated : withoutPhotos(updated)

  try {
    // Belt-and-suspenders: the uid watcher closes the dialog when the route
    // switches contacts, but if a save was already in flight it must not land
    // on another contact's href. Silent abort - the dialog is going away.
    if (props.contact.uid !== openedUid) return
    if (!toSave.href) throw new Error('No CardDAV URL for this contact')
    const vcard = contactToVCard(toSave)
    const newEtag = await updateContact(toSave.href, vcard, toSave.etag)

    // Update store
    const idx = contacts.value.findIndex((c) => c.uid === updated.uid)
    if (idx !== -1) {
      const newList = [...contacts.value]
      newList[idx] = { ...toSave, raw: vcard, etag: newEtag }
      setContacts(newList)
    }

    emit('saved', toSave)
  } catch (err) {
    if (err instanceof ContactConflictError) {
      // The stored vCard changed elsewhere (phone, another tab) after it was
      // loaded: saving would have silently erased those changes.
      conflict.value = true
      saveError.value = $gettext(
        'This contact was changed on the server or on another device. Reload the contacts and apply your changes again.'
      )
    } else {
      saveError.value = cardDAVMessage(err, $gettext)
    }
  } finally {
    saving.value = false
  }
}

/** Re-fetch every contact from the server so the stale local copy is replaced
 *  by the current one; the dialog closes because the edit is obsolete. */
async function reloadAfterConflict() {
  conflict.value = false
  saveError.value = ''
  await loadContacts()
  emit('close')
}
</script>

<style scoped>
.edit-form {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.edit-avatar-row {
  display: flex;
  justify-content: center;
  padding: 0.5rem 0;
}

.edit-section {
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.375rem;
  padding: 0.75rem 1rem 1rem;
  margin: 0;
}

.edit-section-title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--oc-role-on-surface-variant);
  padding: 0 0.25rem;
}

.edit-row {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.5rem;
  align-items: center;
}

.edit-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.edit-row-dynamic {
  display: flex;
  /* Stretch every field to the same height instead of centering: a native
     <select> can render taller than the text input on some platforms, and a
     centred select then spills over whatever sits below the row. */
  align-items: stretch;
}

.edit-row-dynamic > .edit-remove-btn {
  align-self: center;
}

/* Same 0.5rem rhythm as between the rows themselves, so the "Add …" button
   never sits flush against (or on top of) the last field. */
.edit-section > .oc-button {
  margin-top: 0.5rem;
}

.edit-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1;
}

/* The unknown-year checkbox sits under the date input, label beside the box
   rather than above it like the field labels. Styles are scoped, so this is
   the same rule PRMDates carries. */
.edit-field label.edit-check {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 0.35rem;
  margin-top: 0.35rem;
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
}

.edit-field label.edit-check input {
  width: auto;
}

.edit-field label {
  font-size: 0.8rem;
  color: var(--oc-role-on-surface-variant);
}

.edit-grow {
  flex: 1;
}

.edit-remove-btn {
  flex-shrink: 0;
  color: var(--oc-role-error);
}

.edit-address-block {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: var(--oc-role-surface-container-high);
  border-radius: 0.25rem;
}

.edit-address-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.oc-text-input,
.oc-textarea,
.edit-type-select {
  border-radius: 0.25rem;
  font-size: 0.9rem;
  padding: 0.4rem 0.6rem;
  font-family: inherit;
  border: 1px solid var(--oc-role-outline);
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface);
}

.oc-text-input {
  width: 100%;
}
.oc-textarea {
  width: 100%;
  resize: vertical;
}
.edit-type-select {
  width: 8rem;
  flex-shrink: 0;
}

.oc-text-input:focus,
.oc-textarea:focus,
.edit-type-select:focus {
  outline: none;
  border-color: #4d9de0;
  box-shadow: 0 0 0 2px rgba(77, 157, 224, 0.35);
}

.oc-text-input::placeholder,
.oc-textarea::placeholder {
  color: var(--oc-role-on-surface-variant);
}

.edit-error {
  color: var(--oc-role-error);
  font-size: 0.9rem;
  margin: 0;
}

.reload-btn {
  align-self: flex-start;
  padding: 0.4rem 0.9rem;
  border: 1px solid var(--oc-role-primary);
  border-radius: 6px;
  background: transparent;
  color: var(--oc-role-primary);
  font-size: 0.9rem;
  cursor: pointer;
}

.reload-btn:hover {
  background: var(--oc-role-primary);
  color: var(--oc-role-inverse-on-surface, #fff);
}
</style>
