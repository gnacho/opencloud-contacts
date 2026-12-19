<template>
  <component
    :is="href ? 'a' : 'span'"
    :href="href ?? undefined"
    class="contact-link"
    :class="{ 'contact-link-with-icon': icon, 'contact-link--plain': !href }"
    @click="stopIfLink"
  >
    <oc-icon v-if="icon" :name="icon" size="small" />
    <span v-if="icon" class="contact-link-text">{{ value }}</span>
    <template v-else>{{ value }}</template>
  </component>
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

/**
 * Null for a phone number that cannot be a tel: URI (see #104), in which case
 * this renders a span: the number is still worth showing, and an anchor that
 * dials something else is not an improvement on text.
 */
const href = computed(() =>
  props.kind === 'email' ? mailtoHref(props.value) : telHref(props.value)
)

/**
 * Only a link has to keep the click to itself. When there is nothing to open,
 * the click belongs to the row or the card, which opens the contact.
 */
function stopIfLink(event: MouseEvent) {
  if (href.value) event.stopPropagation()
}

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

/* Not a link, so it must not look like one or react to a hover. */
.contact-link--plain,
.contact-link--plain:hover {
  color: inherit;
  text-decoration: none;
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
