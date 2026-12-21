<template>
  <div v-if="updateAvailable" class="ub-banner" role="status">
    <oc-icon name="refresh" size="small" aria-hidden="true" />
    <span class="ub-text">{{ $gettext('A new version of Contacts has been deployed.') }}</span>
    <oc-button appearance="filled" size="small" @click="reload">
      {{ $gettext('Update') }}
    </oc-button>
  </div>
</template>

<script setup lang="ts">
/**
 * Tells the user a deploy has happened, and reloads when they say so.
 *
 * Deliberately not an automatic reload. Reloading this extension reloads the
 * whole of OpenCloud, so doing it unprompted would throw away a contact form
 * somebody had half filled in; the point of noticing early is to let them pick
 * the moment, not to pick it for them.
 *
 * It renders inside each view rather than once in a layout because an extension
 * has no layout of its own: the host owns the app root and the `<router-view>`,
 * and every view mounts its own `<main>`. Only one view is mounted at a time,
 * so this appears once even though it is written four times.
 */
import { useGettext } from 'vue3-gettext'
import { useUpdateAvailable } from '../composables/useUpdateAvailable'

const { $gettext } = useGettext()
const { updateAvailable, reload } = useUpdateAvailable()
</script>

<style scoped>
.ub-banner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-bottom: 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.375rem;
  background: var(--oc-role-surface-container-high);
}

.ub-text {
  flex: 1 1 12rem;
}
</style>
