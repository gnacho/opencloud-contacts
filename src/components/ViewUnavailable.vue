<template>
  <main class="vu-view">
    <div class="vu-card" role="alert">
      <oc-icon name="refresh" size="large" aria-hidden="true" />
      <h2 class="vu-title">{{ $gettext('This view could not be loaded') }}</h2>
      <p class="vu-text">
        {{
          $gettext(
            'The app was updated while this tab was open, so part of it is no longer where the tab expects. Reloading fixes it.'
          )
        }}
      </p>
      <oc-button appearance="filled" @click="reload">
        {{ $gettext('Reload') }}
      </oc-button>
    </div>
  </main>
</template>

<script setup lang="ts">
/**
 * What a route resolves to when its component cannot be fetched.
 *
 * Reached only after `lazyView` has already spent its one reload, so this is
 * the second failure in a row: either the deploy is still in flight or
 * something upstream is wrong. Hence a button the user presses rather than
 * another automatic reload, which would be the loop that flag exists to stop.
 *
 * Kept deliberately free of anything but the host's own components, because it
 * has to work in the situation where the rest of the app's chunks do not.
 */
import { useGettext } from 'vue3-gettext'
import { reloadPage as reload } from '../utils/reload'

const { $gettext } = useGettext()
</script>

<style scoped>
.vu-view {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  height: 100%;
}

.vu-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  max-width: 30rem;
  padding: 2rem;
  text-align: center;
  border: 1px solid var(--oc-role-outline-variant);
  border-radius: 0.5rem;
}

.vu-title {
  margin: 0;
  font-size: 1.1rem;
}

.vu-text {
  margin: 0;
  color: var(--oc-role-on-surface-variant);
}
</style>
