<template>
  <button type="button" class="contact-chip" :title="name" @click="emit('open')">
    <span class="contact-chip-avatar" :style="{ backgroundColor: avatarColor(name) }">{{
      nameInitials(name)
    }}</span>
    <span class="contact-chip-name">{{ name }}</span>
  </button>
</template>

<script setup lang="ts">
import { avatarColor, nameInitials } from '../utils/avatar'

/** A person named on an address-book-wide page, as a link to their card. */
defineProps<{ name: string }>()
const emit = defineEmits<{ open: [] }>()
</script>

<style scoped>
.contact-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  max-width: 100%;
  height: 1.6rem;
  padding: 0 0.6rem 0 0.15rem;
  border-radius: 999px;
  border: 1px solid var(--oc-color-border);
  background: var(--oc-color-background-default);
  color: var(--oc-color-text-default);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.contact-chip:hover {
  border-color: var(--oc-color-swatch-brand-default);
}

.contact-chip-avatar {
  width: 1.3rem;
  height: 1.3rem;
  flex: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.55rem;
  font-weight: 700;
  color: #fff;
}

.contact-chip-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
