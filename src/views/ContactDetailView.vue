<template>
  <div class="detail-layout">
    <!-- The address book down the side, so the next contact is one click
         away. Hidden on narrow screens, where the arrows and "back" remain. -->
    <ContactListPane
      v-if="navList.length"
      class="detail-list"
      :contacts="navList"
      :active-uid="currentUid"
      @open="goToContact"
    />

    <div class="detail-page">
      <UpdateBanner />
      <!-- Loading: on a reload or a direct link the store starts empty -->
      <div v-if="isLoadingContact" class="detail-loading">
        <oc-spinner :aria-label="$gettext('Loading contacts…')" size="medium" />
        <span>{{ $gettext('Loading contacts…') }}</span>
      </div>

      <!-- Not found -->
      <div v-else-if="!contact" class="detail-notfound">
        <oc-icon name="contacts-book" size="xxlarge" color="var(--oc-role-on-surface-variant)" />
        <p>{{ $gettext('Contact not found.') }}</p>
        <oc-button @click="goBack">{{ $gettext('Back to contacts') }}</oc-button>
      </div>

      <template v-else>
        <!-- Topbar: back + prev/next -->
        <div class="detail-topbar">
          <oc-button appearance="raw" :aria-label="$gettext('Back')" @click="goBack">
            <oc-icon name="arrow-left-s" />
            {{ $gettext('Contacts') }}
          </oc-button>
          <div class="detail-nav">
            <oc-button appearance="raw" :disabled="currentIndex <= 0" @click="goPrev">
              <oc-icon name="arrow-up-s" />
            </oc-button>
            <span class="detail-nav-pos">{{ currentIndex + 1 }} / {{ navList.length }}</span>
            <oc-button
              appearance="raw"
              :disabled="currentIndex >= navList.length - 1"
              @click="goNext"
            >
              <oc-icon name="arrow-down-s" />
            </oc-button>
          </div>
        </div>

        <!-- Group card: a container of members, not a person -->
        <div v-if="isGroup" class="detail-header">
          <contact-avatar :contact="contact" size="xl" />
          <div class="detail-header-info">
            <h1 class="detail-name">{{ contact.displayName }}</h1>
            <p class="detail-headline">
              <span class="contact-badge">{{ $gettext('Group') }}</span>
            </p>
          </div>
          <div class="detail-actions">
            <oc-button
              appearance="outline"
              class="btn-destructive"
              @click="showDeleteConfirm = true"
            >
              <oc-icon name="delete-bin" size="small" />{{ $gettext('Delete') }}
            </oc-button>
          </div>
        </div>
        <section v-if="isGroup" class="detail-card detail-card--group">
          <h2 class="detail-card-title">{{ $gettext('Members') }}</h2>
          <p class="detail-members">
            <template
              v-for="({ member, contact: memberContact }, i) in groupMembers(contact)"
              :key="member"
            >
              <button
                v-if="memberContact"
                type="button"
                class="group-member-link"
                @click="goToContact(memberContact.uid)"
              >
                {{ memberContact.displayName }}
              </button>
              <span v-else class="group-member-unknown">{{ memberUid(member) }}</span>
              <span v-if="i < (contact.members?.length ?? 0) - 1" class="group-member-sep">, </span>
            </template>
            <span v-if="!contact.members?.length" class="text-muted">{{
              $gettext('No members.')
            }}</span>
          </p>
          <p class="group-delete-note">
            {{ $gettext('Editing groups is not supported yet.') }}
          </p>
        </section>

        <template v-else>
          <!-- Header: who, and the things you do with them -->
          <div class="detail-header">
            <contact-avatar :contact="contact" size="xl" />
            <div class="detail-header-info">
              <h1 class="detail-name">{{ contact.displayName }}</h1>
              <p v-if="headline" class="detail-headline">{{ headline }}</p>
            </div>
            <div class="detail-actions">
              <oc-button
                v-if="contact.emails.length"
                appearance="outline"
                @click="openHref(mailtoHref(contact.emails[0].value))"
              >
                <oc-icon name="mail" size="small" />{{ $gettext('Email') }}
              </oc-button>
              <oc-button v-if="callHref" appearance="outline" @click="openHref(callHref)">
                <oc-icon name="phone" size="small" />{{ $gettext('Call') }}
              </oc-button>
              <oc-button appearance="outline" @click="showEdit = true">
                <oc-icon name="edit" size="small" />{{ $gettext('Edit') }}
              </oc-button>
              <oc-button
                appearance="outline"
                :aria-label="$gettext('Download vCard')"
                :title="$gettext('Download vCard')"
                @click="downloadVCard"
              >
                <oc-icon name="download" size="small" />
              </oc-button>
              <oc-button
                appearance="outline"
                class="btn-destructive"
                :aria-label="$gettext('Delete')"
                :title="$gettext('Delete')"
                @click="showDeleteConfirm = true"
              >
                <oc-icon name="delete-bin" size="small" />
              </oc-button>
            </div>
          </div>

          <!-- Body: the relationship in the main column when the CRM is on,
               the card's own fields beside it. Without the CRM the panel
               renders nothing and the card takes the whole width. -->
          <div class="detail-body" :class="{ 'detail-body--plain': !crm.maybeEnabled.value }">
            <PRMPanel
              v-if="crm.maybeEnabled.value"
              class="detail-main"
              :uid="contact.uid"
              :href="contact.href"
              :birthday="contact.birthday"
              :contacts="relatableContacts"
              @navigate="goToContact"
            />

            <aside class="detail-aside">
              <section class="detail-card">
                <h2 class="detail-card-title">{{ $gettext('Contact details') }}</h2>
                <div class="detail-rows">
                  <a
                    v-for="(email, i) in contact.emails"
                    :key="`e${i}`"
                    :href="mailtoHref(email.value)"
                    class="detail-row detail-row--link"
                  >
                    <span class="detail-row-label">{{ emailLabel(email.type) }}</span>
                    <span class="detail-row-value">{{ email.value }}</span>
                  </a>
                  <!-- A div when the number cannot be dialled, see #104: the row
                       still shows it, it just does not pretend to call it. -->
                  <component
                    :is="telHref(phone.value) ? 'a' : 'div'"
                    v-for="(phone, i) in contact.phones"
                    :key="`p${i}`"
                    :href="telHref(phone.value) ?? undefined"
                    class="detail-row"
                    :class="{ 'detail-row--link': telHref(phone.value) }"
                  >
                    <span class="detail-row-label">{{ phoneLabel(phone.type) }}</span>
                    <span class="detail-row-value">{{ phone.value }}</span>
                  </component>
                  <!-- An address with nothing in it is an `ADR;TYPE=HOME:;;;;;;`
                       some other client wrote: printing its type label next to
                       an empty value says less than not printing it (#218). -->
                  <div
                    v-for="(addr, i) in contact.addresses.filter(addressHasContent)"
                    :key="`a${i}`"
                    class="detail-row"
                  >
                    <span class="detail-row-label">{{ addr.type || $gettext('Address') }}</span>
                    <span class="detail-row-value">{{ formatAddress(addr) }}</span>
                  </div>
                  <!-- #272: a website is edited, imported and exported, and the
                       sheet was the only place that did not know it exists. Only
                       http(s) becomes a link: `URL:javascript:...` on a card from
                       another client is printed, not turned into an anchor. -->
                  <component
                    :is="webHref(site.value) ? 'a' : 'div'"
                    v-for="(site, i) in contact.websites ?? []"
                    :key="`w${i}`"
                    :href="webHref(site.value) ?? undefined"
                    :target="webHref(site.value) ? '_blank' : undefined"
                    :rel="webHref(site.value) ? 'noopener noreferrer' : undefined"
                    class="detail-row"
                    :class="{ 'detail-row--link': webHref(site.value) }"
                  >
                    <span class="detail-row-label">{{ websiteLabel(site.type) }}</span>
                    <span class="detail-row-value">{{ site.value }}</span>
                  </component>
                  <div v-if="contact.birthday" class="detail-row">
                    <span class="detail-row-label">{{ $gettext('Birthday') }}</span>
                    <span class="detail-row-value">{{
                      formatVCardBirthday(contact.birthday, locale)
                    }}</span>
                  </div>
                  <!-- #277: the editors ask for it and the sheet did not show it. -->
                  <div v-if="contact.nickname" class="detail-row">
                    <span class="detail-row-label">{{ $gettext('Nickname') }}</span>
                    <span class="detail-row-value">{{ contact.nickname }}</span>
                  </div>
                  <div v-if="contact.note" class="detail-row">
                    <span class="detail-row-label">{{ $gettext('Note') }}</span>
                    <span class="detail-row-value detail-row-value--note">{{ contact.note }}</span>
                  </div>
                  <p v-if="!hasDetails" class="text-muted detail-empty">
                    {{ $gettext('No contact details yet.') }}
                  </p>
                </div>
                <div v-if="contact.categories?.length" class="detail-categories">
                  <span v-for="cat in contact.categories" :key="cat" class="detail-category-chip">{{
                    cat
                  }}</span>
                </div>
              </section>
            </aside>
          </div>
        </template>

        <!-- Edit dialog -->
        <edit-contact-dialog
          v-if="showEdit"
          :contact="contact"
          @close="showEdit = false"
          @saved="onSaved"
        />

        <!-- Delete confirmation -->
        <oc-modal
          v-if="showDeleteConfirm"
          :title="isGroup ? $gettext('Delete group') : $gettext('Delete contact')"
          show-cancel-action
          :button-confirm-text="deleting ? $gettext('Deleting…') : $gettext('Delete')"
          :button-confirm-disabled="deleting"
          element-class="modal-destructive"
          @cancel="showDeleteConfirm = false"
          @confirm="performDelete"
        >
          <template #content>
            <p v-if="isGroup">
              {{ $gettext('Delete the group "%{name}"?', { name: contact.displayName }) }}
            </p>
            <p v-else>{{ $gettext('Delete "%{name}"?', { name: contact.displayName }) }}</p>
            <p v-if="isGroup" class="group-delete-note">
              {{ $gettext('Deleting this group does not delete its members.') }}
            </p>
            <p v-if="deleteError" class="delete-error">{{ deleteError }}</p>
          </template>
        </oc-modal>
      </template>

      <!-- The version and nothing else: it is the first thing anyone needs when
           reporting that something is broken, and this app has no help panel to
           hold it. Attribution for the fork this started from lives in the
           repository, not in the chrome of someone's own installation. -->
      <footer class="contacts-footer">{{ $gettext('Contacts') }} v{{ appVersion }}</footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { version as appVersion } from '../../package.json'
import { useRouter, useRoute, useUserStore } from '@opencloud-eu/web-pkg'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { useGettext } from 'vue3-gettext'
import { useContactStore } from '../composables/useContactStore'
import { useCardDAV } from '../composables/useCardDAV'
import { contactToVCard } from '../utils/vcard-builder'
import { mailtoHref, telHref, webHref } from '../utils/links'
import { cardDAVMessage } from '../utils/carddav-error'
import { downloadText, safeFileName } from '../utils/download'
import UpdateBanner from '../components/UpdateBanner.vue'
import ContactAvatar from '../components/ContactAvatar.vue'
import EditContactDialog from '../components/EditContactDialog.vue'
import ContactListPane from '../components/ContactListPane.vue'
import { useCRM } from '../composables/useCRM'
import { useRecentContacts } from '../composables/useRecentContacts'
import PRMPanel from '../components/PRMPanel.vue'
import { addressHasContent, formatAddress } from '../utils/contact-address'
import { formatVCardBirthday } from '../utils/prm-format'
import type { Contact } from '../types/contact'
import { APP_ID } from '../config'

const { $gettext, current: locale } = useGettext()
const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const {
  navigationList,
  contacts,
  findByUid,
  setContacts,
  setNavigationList,
  resolveMember,
  memberUid
} = useContactStore()
const { deleteContactEntry, loadContacts, loading } = useCardDAV()

const crm = useCRM()
const { touch } = useRecentContacts()

const showEdit = ref(false)
const showDeleteConfirm = ref(false)
const deleting = ref(false)
const deleteError = ref('')

/**
 * The uid of the contact being shown.
 *
 * The route declares `/contact/:uid`, so the router has already parsed it and
 * decoded it. This used to be seeded from `window.location.pathname` and then
 * kept in step by a watch on the route, which meant the first render read the
 * address bar and every later one read the router: two sources for one fact,
 * and the address bar is the one that is wrong inside a client-side
 * navigation.
 *
 * The path is still read as a fallback, because it is the same route object
 * and costs nothing, and a host that hands over a route before matching it
 * against this app's own records would otherwise render an empty page.
 */
function uidFromRoute(current: RouteLocationNormalizedLoaded): string {
  const param = current.params?.uid
  if (typeof param === 'string' && param) return param
  const parts = current.path.split('/contact/')
  return parts.length > 1 ? decodeURIComponent(parts[1].split('/')[0]) : ''
}

// A ref and not a computed: leaving for the list empties the uid, and a
// computed would blank the card while the transition is still running.
const currentUid = ref(uidFromRoute(route.value))
watch(
  () => route.value,
  (current) => {
    const uid = uidFromRoute(current)
    if (uid) currentUid.value = uid
  },
  { deep: true }
)

// On user switch navigate to the list; ContactsView will reset the store and reload.
watch(
  () => userStore.user?.id,
  (id, prevId) => {
    if (prevId && id !== prevId) {
      router.push(`/${APP_ID}/list`)
    }
  }
)

const contact = computed<Contact | undefined>(() => findByUid(currentUid.value))

/**
 * The number the Call button dials, or null when there is nothing to dial:
 * either the card holds no phone at all, or the first one cannot be expressed
 * as a tel: URI (#104). A button that is there but does nothing when pressed
 * is the one outcome worth avoiding.
 */
const callHref = computed(() => {
  const first = contact.value?.phones[0]?.value
  return first ? telHref(first) : null
})

// The home page lists who was opened last. Only a contact that exists counts:
// a stale link to a deleted card is not something to come back to.
watch(
  () => contact.value?.uid,
  (uid) => {
    if (uid && contact.value?.kind !== 'group') touch(uid)
  },
  { immediate: true }
)

/** "Product lead · Lumen Labs", or nothing. */
const headline = computed(() =>
  [contact.value?.title, contact.value?.organization].filter(Boolean).join(' · ')
)

const hasDetails = computed(() => {
  const c = contact.value
  if (!c) return false
  return !!(
    c.emails.length ||
    c.phones.length ||
    c.addresses.length ||
    c.websites?.length ||
    c.nickname ||
    c.birthday ||
    c.note
  )
})

// A KIND:group card is a container of members, not a person: it gets its own
// card here (members as links, no person fields, no person editor).
const isGroup = computed(() => contact.value?.kind === 'group')

/** A group's members resolved to their loaded contacts, in card order. */
function groupMembers(group: Contact): { member: string; contact?: Contact }[] {
  return (group.members ?? []).map((member) => ({ member, contact: resolveMember(member) }))
}

// A reload or a shared link lands here with an empty store: the list view was
// the only place that ever fetched the contacts, so this view looked up a
// record nobody had loaded and answered "Contact not found" for a contact that
// exists. Load them when this UID is not in the store yet.
const loadAttempted = ref(false)
onMounted(async () => {
  if (findByUid(currentUid.value)) {
    loadAttempted.value = true
    return
  }
  try {
    await loadContacts()
  } catch {
    // Falling through to "Contact not found" is enough here; the composable
    // keeps the error in its own state.
  } finally {
    loadAttempted.value = true
  }
})

// While the first load is in flight (or before it starts) the contact is
// genuinely unknown, which is not the same as missing.
const isLoadingContact = computed(() => !contact.value && (loading.value || !loadAttempted.value))

// Navigate in the same order as the list (sorted/filtered at time of opening)
const navList = computed(() => navigationList.value)
const currentIndex = computed(() => navList.value.findIndex((c) => c.uid === currentUid.value))

function goBack() {
  router.push(`/${APP_ID}/list`)
}

function onSaved(updated: Contact) {
  showEdit.value = false
  // Ensure currentUid still matches the saved contact (UID is stable)
  currentUid.value = updated.uid
}

function openHref(url: string) {
  window.location.href = url
}

function downloadVCard() {
  const c = contact.value
  if (!c) return
  downloadText(`${safeFileName(c.displayName)}.vcf`, 'text/vcard;charset=utf-8', contactToVCard(c))
}

async function performDelete() {
  const c = contact.value
  if (!c) return

  deleting.value = true
  deleteError.value = ''
  try {
    if (!c.href) throw new Error('No CardDAV URL')
    await deleteContactEntry(c.href, c.etag)
    // Remove from both stores so prev/next navigation stays consistent
    setContacts(contacts.value.filter((x) => x.uid !== c.uid))
    setNavigationList(navigationList.value.filter((x) => x.uid !== c.uid))
    showDeleteConfirm.value = false
    router.push(`/${APP_ID}/list`)
  } catch (err) {
    deleteError.value = cardDAVMessage(err, $gettext)
  } finally {
    deleting.value = false
  }
}

/**
 * The address book as the relationship panel needs it: a UID and a name. The
 * prm module stores UIDs and holds no names of its own, so every name on that
 * panel is resolved here, from the contacts already loaded.
 */
const relatableContacts = computed(() =>
  contacts.value.map((c) => ({ uid: c.uid, displayName: c.displayName }))
)

/** Open a related contact. Keeps currentUid in step, like the arrows do. */
function goToContact(uid: string) {
  if (!uid || uid === currentUid.value) return
  currentUid.value = uid
  router.push(`/${APP_ID}/contact/${encodeURIComponent(uid)}`)
}

function goPrev() {
  const idx = currentIndex.value
  if (idx > 0) {
    const target = navList.value[idx - 1]
    currentUid.value = target.uid
    router.push(`/${APP_ID}/contact/${encodeURIComponent(target.uid)}`)
  }
}

function goNext() {
  const idx = currentIndex.value
  if (idx < navList.value.length - 1) {
    const target = navList.value[idx + 1]
    currentUid.value = target.uid
    router.push(`/${APP_ID}/contact/${encodeURIComponent(target.uid)}`)
  }
}

function phoneLabel(type?: string): string {
  if (!type) return $gettext('Phone')
  const t = type.toUpperCase()
  if (t.includes('CELL') || t.includes('MOBILE')) return $gettext('Mobile')
  if (t.includes('WORK')) return $gettext('Phone (work)')
  if (t.includes('HOME')) return $gettext('Phone (home)')
  if (t.includes('FAX')) return $gettext('Fax')
  if (t.includes('PAGER')) return $gettext('Pager')
  return $gettext('Phone')
}

function websiteLabel(type?: string): string {
  if (!type) return $gettext('Website')
  const t = type.toUpperCase()
  if (t.includes('WORK')) return $gettext('Website (work)')
  if (t.includes('HOME')) return $gettext('Website (home)')
  return $gettext('Website')
}

function emailLabel(type?: string): string {
  if (!type || type.toUpperCase() === 'INTERNET') return $gettext('Email')
  const t = type.toUpperCase()
  if (t.includes('WORK')) return $gettext('Email (work)')
  if (t.includes('HOME')) return $gettext('Email (home)')
  return $gettext('Email')
}
</script>

<style scoped>
/* List pane + page. The pane goes on narrow screens, where the page alone is
   already as wide as the screen. */
.detail-layout {
  display: grid;
  grid-template-columns: minmax(16rem, 20rem) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
}

.detail-list {
  height: 100%;
  overflow: hidden;
}

@media (max-width: 1100px) {
  .detail-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .detail-list {
    display: none;
  }
}

.detail-page {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  padding: 0 2rem 2rem;
  overflow-y: auto;
  box-sizing: border-box;
}

/* --- Topbar --- */
.detail-topbar {
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--oc-role-outline-variant);
  margin-bottom: 1.5rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.detail-nav {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.detail-nav-pos {
  font-size: 0.85rem;
  color: var(--oc-role-on-surface-variant);
  min-width: 4rem;
  text-align: center;
}

.delete-error {
  color: var(--oc-role-error);
}

/* --- Header --- */
.detail-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1.25rem;
  margin-bottom: 1.5rem;
}

.detail-header-info {
  flex: 1 1 16rem;
  min-width: 0;
}

.detail-name {
  font-size: 1.6rem;
  font-weight: 700;
  margin: 0;
  line-height: 1.2;
  letter-spacing: -0.01em;
}

.detail-headline {
  font-size: 0.95rem;
  color: var(--oc-role-on-surface-variant);
  margin: 0.25rem 0 0;
}

.detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

/* --- Body: relationship + card --- */
.detail-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem);
  gap: 1.5rem;
  align-items: start;
}

.detail-body--plain {
  grid-template-columns: minmax(0, 46rem);
}

.detail-body--plain .detail-rows {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  column-gap: 1.5rem;
}

@media (max-width: 900px) {
  .detail-body {
    grid-template-columns: minmax(0, 1fr);
  }
}

.detail-card {
  background: var(--oc-role-surface-container-high);
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.75rem;
  padding: 1rem 1.25rem;
}

.detail-card--group {
  max-width: 46rem;
}

.detail-card-title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--oc-role-on-surface-variant);
  margin: 0 0 0.5rem;
}

.detail-row {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  padding: 0.5rem 0;
  border-top: 1px solid var(--oc-role-outline-variant);
  text-decoration: none;
  color: inherit;
}

.detail-row-label {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
}

.detail-row-value {
  font-size: 0.9rem;
  word-break: break-word;
}

.detail-row--link .detail-row-value {
  color: var(--oc-role-primary);
}

.detail-row--link:hover .detail-row-value {
  text-decoration: underline;
}

.detail-row-value--note {
  white-space: pre-wrap;
}

.detail-empty {
  font-size: 0.85rem;
}

.detail-members {
  margin: 0;
  line-height: 1.8;
}

.group-delete-note {
  margin: 0.75rem 0 0;
  font-size: 0.8rem;
  color: var(--oc-role-on-surface-variant);
}

.group-member-link {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: inherit;
  color: var(--oc-role-primary);
  cursor: pointer;
  text-decoration: none;
}

.group-member-link:hover {
  text-decoration: underline;
}

.group-member-unknown,
.group-member-sep,
.text-muted {
  color: var(--oc-role-on-surface-variant);
}

.contact-badge {
  display: inline-block;
  padding: 0 0.4rem;
  border-radius: 4px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--oc-role-surface);
  color: var(--oc-role-on-surface-variant);
}

.detail-categories {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--oc-role-outline-variant);
}

.detail-category-chip {
  display: inline-block;
  padding: 0.15rem 0.65rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  border: 1.5px solid var(--oc-role-primary);
  color: var(--oc-role-primary);
  line-height: 1.6;
}

.detail-notfound,
.detail-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  padding: 4rem 0;
  color: var(--oc-role-on-surface-variant);
}

.contacts-footer {
  margin-top: auto;
  padding-top: 2rem;
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant);
  text-align: center;
}
</style>
