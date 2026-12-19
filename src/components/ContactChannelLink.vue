<template>
  <a :href="href" class="contact-link" :class="{ 'contact-link-with-icon': icon }" @click.stop>
    <oc-icon v-if="icon" :name="icon" size="small" />
    <span v-if="icon" class="contact-link-text">{{ value }}</span>
    <template v-else>{{ value }}</template>
  </a>
</template>

<script setup lang="ts">
/**
 * A contact's email address or phone number, as something clickable.
 *
 * The `@click.stop` is the reason this is one component and not a bare anchor
 * in four places: both the row and the card open the contact when clicked, so
 * every one of these links has to stop the click from reaching its container,
 * and forgetting it on a new one means a click on an address navigates instead
 * of starting a mail.
 */
import { computed } from 'vue'
import { mailtoHref, telHref } from '../utils/links'

const props = withDefaults(
  defineProps<{
    kind: 'email' | 'phone'
    value: string
    /** The card grid labels each line with an icon; the table has columns. */
    withIcon?: boolean
  }>(),
  { withIcon: false }
)

const href = computed(() =>
  props.kind === 'email' ? mailtoHref(props.value) : telHref(props.value)
)

const icon = computed(() => (props.withIcon ? (props.kind === 'email' ? 'mail' : 'phone') : null))
</script>

<style scoped>
.contact-link {
  color: var(--oc-color-swatch-brand-default);
  text-decoration: none;
}

.contact-link:hover {
  text-decoration: underline;
}

.contact-link-with-icon {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
  font-size: 0.8rem;
}

/* The address is the part that has to give: a long one would otherwise push
   the icon out of the card. */
.contact-link-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
