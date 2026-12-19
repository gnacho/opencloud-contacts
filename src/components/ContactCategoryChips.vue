<template>
  <span v-if="categories?.length" class="contact-categories">
    <span v-for="cat in categories" :key="cat" class="contact-category-chip">{{ cat }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * The pill-shaped group names under a contact.
 *
 * `CATEGORIES` is what a vCard calls a group membership, so these are the same
 * chips in the card grid and in the table. They were two copies of the markup
 * sharing one block of CSS, which only worked while both presentations lived in
 * the same file.
 */
defineProps<{ categories?: string[] }>()
</script>

<style scoped>
.contact-categories {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-top: 0.2rem;
}

.contact-category-chip {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  /* The host theme sets a background on spans inside a table cell, so this has
     to win over it rather than merely come after it. */
  background: var(--oc-color-swatch-brand-default) !important;
  color: #fff !important;
  line-height: 1.6;
}
</style>
