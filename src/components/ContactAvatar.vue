<template>
  <div class="contact-avatar" :class="`contact-avatar--${size}`" :style="style" aria-hidden="true">
    <img v-if="contact.photoUrl" :src="contact.photoUrl" alt="" class="contact-avatar-img" />
    <span v-else class="contact-avatar-initials">{{ initials }}</span>
  </div>
</template>

<script setup lang="ts">
/**
 * The circle beside a name: the contact's photo, or its initials on a colour
 * derived from the name.
 *
 * It is `aria-hidden` in every case, photo or not. The display name is always
 * rendered right next to it in all four places this appears, so announcing the
 * circle as well says the name twice, or reads "AL" out as a word in front of
 * the name it was made from. The list had `:aria-hidden="!!contact.photoUrl"`,
 * which is both halves of that backwards: it hid the photo and the alt text it
 * carried, and left the initials audible.
 *
 * A comment above the root element would make this a fragment, which breaks
 * attribute fallthrough, so it lives here.
 */
import { computed } from 'vue'
import type { Contact } from '../types/contact'
import { contactAvatarStyle, contactInitials } from '../utils/avatar'

const props = withDefaults(
  defineProps<{
    contact: Contact
    /** A table row, a card in the grid, and the header of a contact's page. */
    size?: 'sm' | 'lg' | 'xl'
  }>(),
  { size: 'sm' }
)

const style = computed(() => contactAvatarStyle(props.contact))
const initials = computed(() => contactInitials(props.contact))
</script>

<style scoped>
.contact-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 50%;
}

.contact-avatar-initials {
  font-weight: 700;
  color: #fff;
  line-height: 1;
}

.contact-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.contact-avatar--sm {
  width: 2.25rem;
  height: 2.25rem;
}

.contact-avatar--sm .contact-avatar-initials {
  font-size: 0.85rem;
}

.contact-avatar--lg {
  width: 3rem;
  height: 3rem;
}

.contact-avatar--lg .contact-avatar-initials {
  font-size: 1.05rem;
}

/* The header of a contact's own page, where the circle sits half over the
   coloured band and needs to read as lifted off it. */
.contact-avatar--xl {
  width: 5rem;
  height: 5rem;
  border: 3px solid rgba(255, 255, 255, 0.7);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
}

.contact-avatar--xl .contact-avatar-initials {
  font-size: 1.75rem;
}
</style>
