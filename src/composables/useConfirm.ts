/**
 * An awaitable confirmation, so a dialog can replace `window.confirm` without
 * turning every call site inside out.
 *
 * Twelve delete handlers were written as `if (!window.confirm(q)) return`,
 * which reads top to bottom and keeps the question next to what it guards. A
 * component-shaped dialog normally forces that apart: the click stores a
 * pending item, the template renders a dialog, and the handler moves into its
 * `@confirm`, which is three places to look instead of one, per call site,
 * twelve times.
 *
 * This keeps the shape:
 *
 *     if (!(await confirm.ask($gettext('Delete the note "%{label}"?', { label })))) return
 *
 * `ask` renders the dialog by setting `question`, and resolves when the user
 * answers it. Nothing blocks: the rest of the tab keeps running, which is the
 * other half of the problem with `window.confirm`.
 */

import { ref } from 'vue'

export interface Confirmation {
  /** The question. Shown as the dialog's title, which is what the native
   *  confirm did with it too. */
  question: string
  /** Extra context under the question. The native dialog had nowhere to put
   *  this, which is why it was printed next to buttons instead. */
  detail?: string
  /** Label of the confirm button. Defaults to the dialog's own "Delete". */
  confirmText?: string
}

export function useConfirm() {
  const pending = ref<Confirmation | null>(null)
  let answer: ((ok: boolean) => void) | null = null

  function ask(confirmation: Confirmation | string): Promise<boolean> {
    // A second question while one is open cannot be answered any more, and a
    // caller awaiting it would hang forever: decline it.
    answer?.(false)
    pending.value = typeof confirmation === 'string' ? { question: confirmation } : confirmation
    return new Promise<boolean>((resolve) => {
      answer = resolve
    })
  }

  function settle(ok: boolean) {
    pending.value = null
    const resolve = answer
    answer = null
    resolve?.(ok)
  }

  return {
    pending,
    ask,
    accept: () => settle(true),
    decline: () => settle(false)
  }
}
