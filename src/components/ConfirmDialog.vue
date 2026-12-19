<template>
  <oc-modal
    :title="confirmation.question"
    :button-confirm-text="confirmation.confirmText ?? $gettext('Delete')"
    show-cancel-action
    element-class="confirm-dialog modal-destructive"
    @cancel="$emit('cancel')"
    @confirm="$emit('confirm')"
  >
    <template v-if="confirmation.detail" #content>
      <p class="confirm-detail">{{ confirmation.detail }}</p>
    </template>
  </oc-modal>
</template>

<script setup lang="ts">
/**
 * The question a destructive action asks, in the app's own dialog instead of
 * the browser's.
 *
 * Paired with `useConfirm`, which owns the pending question and resolves the
 * promise the handler is awaiting, so a call site stays the one line it was.
 *
 * `show-cancel-action` is not optional here: OcModal renders its textual cancel
 * button only under that flag, and a destructive question that can only be
 * declined through the cross in the header is what #90 was about.
 *
 * Not teleported, like every other dialog in this app: OcModal's backdrop is
 * `position: fixed`, and no ancestor of these panels establishes a containing
 * block (no transform, filter or contain anywhere in the views), so it covers
 * the viewport from wherever it is mounted.
 */
import { useGettext } from 'vue3-gettext'
import type { Confirmation } from '../composables/useConfirm'

defineProps<{ confirmation: Confirmation }>()
defineEmits<{ confirm: []; cancel: [] }>()

const { $gettext } = useGettext()
</script>

<style scoped>
.confirm-detail {
  margin: 0;
  color: var(--oc-role-on-surface-variant);
}
</style>
