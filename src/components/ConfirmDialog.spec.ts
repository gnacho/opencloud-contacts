// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mountWithGettext, confirmation } from '../test-utils/mount'
import ConfirmDialog from './ConfirmDialog.vue'

/**
 * The dialog that replaced `window.confirm` (issue #74). The native one could
 * only ever be declined, cancelled and read in the browser's own language; the
 * things asserted here are the ones it could not do.
 */
describe('ConfirmDialog', () => {
  it('asks the question as the dialog title, like the native one did', () => {
    const wrapper = mountWithGettext(ConfirmDialog, {
      confirmation: { question: 'Delete the note "Groceries"?' }
    })

    expect(confirmation(wrapper).question).toBe('Delete the note "Groceries"?')
    // No detail paragraph unless there is a detail: an empty <p> under the
    // question pushes the buttons down for nothing.
    expect(confirmation(wrapper).detail).toBeNull()
  })

  it('shows the detail under the question, which a native confirm had nowhere to put', () => {
    const wrapper = mountWithGettext(ConfirmDialog, {
      confirmation: {
        question: 'Delete the address book "Work"?',
        detail: '12 contacts will be deleted with it.'
      }
    })

    expect(confirmation(wrapper).detail).toBe('12 contacts will be deleted with it.')
  })

  it('can be declined, not only confirmed', async () => {
    const wrapper = mountWithGettext(ConfirmDialog, { confirmation: { question: 'Delete?' } })

    // #90 was the other half of this: OcModal renders its textual cancel button
    // only under `showCancelAction`, so a dialog without it can be declined
    // through the cross in the header and nothing else.
    await confirmation(wrapper).decline()
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()

    await confirmation(wrapper).accept()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  it('labels the confirm button Delete, and takes another label when asked', () => {
    const wrapper = mountWithGettext(ConfirmDialog, { confirmation: { question: 'Delete?' } })
    expect(wrapper.find('.oc-modal-body-actions-confirm').text()).toBe('Delete')

    const other = mountWithGettext(ConfirmDialog, {
      confirmation: { question: 'Discard the draft?', confirmText: 'Discard' }
    })
    expect(other.find('.oc-modal-body-actions-confirm').text()).toBe('Discard')
  })

  it('speaks the app language, not the browser one', () => {
    const wrapper = mountWithGettext(
      ConfirmDialog,
      { confirmation: { question: '¿Eliminar?' } },
      { language: 'es' }
    )

    // The whole reason this component exists: `window.confirm` labels its
    // buttons in the browser's language, so a Spanish app in an English browser
    // asked a Spanish question over OK/Cancel.
    expect(wrapper.find('.oc-modal-body-actions-confirm').text()).toBe('Eliminar')
    // Cancel is not asserted: OcModal labels that one from the design system's
    // own translations, not from this app's, which is the finding behind
    // dropping `button-cancel-text`. The stub hardcodes it for the same reason.
    expect(wrapper.find('.oc-modal-body-actions-cancel').exists()).toBe(true)
  })

  it('is marked as destructive, so the confirm button is not a neutral one', () => {
    const wrapper = mountWithGettext(ConfirmDialog, { confirmation: { question: 'Delete?' } })

    // `modal-destructive` is the hook #91 added for the red confirm button;
    // Cancel stays neutral inside it.
    expect(wrapper.find('.oc-modal').classes()).toContain('modal-destructive')
  })
})
