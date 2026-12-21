<template>
  <div class="crm-page">
    <div class="crm-page-inner">
      <header class="crm-page-head">
        <div class="crm-page-titles">
          <h1 class="crm-page-title">{{ title }}</h1>
          <p v-if="subtitle" class="crm-page-subtitle">{{ subtitle }}</p>
        </div>
        <select
          v-if="books.length > 1"
          :value="book"
          class="oc-text-input crm-page-book"
          :aria-label="$gettext('Address book')"
          @change="emit('update:book', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="b in books" :key="b.path" :value="b.path">{{ b.label }}</option>
        </select>
        <slot name="actions" />
      </header>

      <!-- The module is not on this server, or this user switched it off. The
           page says so instead of rendering an empty dashboard. -->
      <div v-if="unavailable" class="crm-page-off">
        <p class="crm-page-off-title">{{ $gettext('The relationship features are off.') }}</p>
        <p>
          {{
            $gettext(
              'They need the prm module of ocapps on the server, and they can be switched on or off for you in the settings.'
            )
          }}
        </p>
      </div>
      <div v-else-if="loading" class="crm-page-loading">
        <oc-spinner size="medium" :aria-label="$gettext('Loading…')" />
      </div>
      <template v-else>
        <p v-if="error" class="crm-page-error" role="alert">{{ error }}</p>
        <slot />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useGettext } from 'vue3-gettext'

/**
 * The frame every address-book-wide relationship page shares: a title, the
 * book picker when there is more than one, and the three states that are not
 * content (off, loading, failed). Keeping them here means each page only
 * writes what is different about it.
 */

defineProps<{
  title: string
  subtitle?: string
  book: string
  books: Array<{ path: string; label: string }>
  loading?: boolean
  unavailable?: boolean
  error?: string
}>()

const emit = defineEmits<{ 'update:book': [path: string] }>()

useGettext()
</script>

<style scoped>
.crm-page {
  height: 100%;
  overflow-y: auto;
  padding: 1.75rem 2rem 3rem;
  box-sizing: border-box;
}

.crm-page-inner {
  max-width: 76rem;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.crm-page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem;
}

.crm-page-titles {
  flex: 1 1 20rem;
  min-width: 0;
}

.crm-page-title {
  margin: 0;
  font-size: 1.7rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.crm-page-subtitle {
  margin: 0.25rem 0 0;
  color: var(--oc-role-on-surface-variant);
}

.crm-page-book {
  max-width: 16rem;
}

.crm-page-off {
  border: 1px dashed var(--oc-role-outline-variant);
  border-radius: 0.75rem;
  padding: 1.5rem;
  color: var(--oc-role-on-surface-variant);
}

.crm-page-off-title {
  margin: 0 0 0.25rem;
  font-weight: 600;
  color: var(--oc-role-on-surface);
}

.crm-page-loading {
  padding: 3rem 0;
  display: flex;
  justify-content: center;
}

.crm-page-error {
  color: var(--oc-role-error);
}
</style>
