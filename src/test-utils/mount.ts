/* eslint-disable vue/component-definition-name-casing --
 * This file is the stub registry for the host's design system, so the names
 * have to be the kebab-case tags the templates use (`oc-modal`), because that
 * is what Vue resolves them by. */
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import { createGettext } from 'vue3-gettext'

import translations from '../../l10n/translations.json'

// This file exists to define one stub per host component; that is its whole
// job, so the one-component-per-file rule does not apply.
/* eslint-disable vue/one-component-per-file */

/**
 * Mounting a component of this app needs two things the host application
 * normally provides: the gettext instance behind every `$gettext`, and the
 * design system components registered globally as `oc-*`.
 *
 * The stubs are written as render functions rather than templates because the
 * `vue` the test run resolves is the runtime-only build: a `template` option
 * would throw at mount time instead of rendering.
 */

/** Attributes fall through to the root element, which is the point: a stub
 *  that swallowed `aria-label` would make the real queries untestable. */
function passthrough(tag: string, cls: string): Component {
  return defineComponent({
    name: cls,
    setup(_props, { slots }) {
      return () => h(tag, { class: cls }, slots.default?.())
    }
  })
}

/**
 * `oc-button` is a real `<button>` so that `type="submit"` submits, `disabled`
 * disables, and a click is a click. A `<div>` with a handler would pass tests
 * that the browser fails.
 */
const stubs: Record<string, Component> = {
  'oc-button': passthrough('button', 'oc-button'),
  'oc-icon': passthrough('span', 'oc-icon'),
  'oc-spinner': passthrough('span', 'oc-spinner'),
  'oc-text-input': passthrough('input', 'oc-text-input'),
  // Mounting a view that contains any of these used to log
  // "Failed to resolve component" and render nothing in its place, which hides
  // whatever the component was meant to show from every assertion.
  // The real oc-search-bar is a v-model input; a plain passthrough would drop
  // the two-way binding, so a test cannot type into it and the view never sees
  // a filter change.
  'oc-search-bar': defineComponent({
    name: 'oc-search-bar',
    props: { modelValue: { type: String, default: '' } },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          class: 'oc-search-bar',
          value: props.modelValue,
          onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value)
        })
    }
  }),
  'oc-info-drop': passthrough('div', 'oc-info-drop'),
  'oc-modal': ocModalStub()
}

/**
 * `oc-modal` is the root element of every dialog in this app, so a stub that
 * only renders the default slot makes a dialog test prove nothing about the
 * part the user actually operates: the title and the two action buttons live
 * in the component, not in the slot.
 *
 * This one mirrors the real OcModal of `@opencloud-eu/web-pkg` v8.3.0, which
 * is the version in `package.json`, read from
 * `packages/design-system/src/components/OcModal/OcModal.vue` at tag v8.3.0:
 *
 * - the title is an `<h2>` and the dialog is `role="dialog"` labelled by it;
 * - the header always carries a close button whose accessible name is the
 *   translated "Cancel", and it emits `cancel`;
 * - the footer shows the confirm button, labelled `buttonConfirmText` and
 *   defaulting to "Confirm", disabled by `buttonConfirmDisabled`;
 * - the footer shows a second, textual Cancel button **only** when
 *   `showCancelAction` is set. That default is why a dialog that passes a
 *   cancel label and nothing else gets no textual Cancel at all.
 *
 * Deliberately not modelled: the focus trap, the spinner delay and the
 * built-in input. No dialog here uses `has-input`, and a fake focus trap would
 * assert the stub rather than the app.
 */
function ocModalStub(): Component {
  return defineComponent({
    name: 'oc-modal',
    props: {
      title: { type: String, default: '' },
      buttonConfirmText: { type: String, default: 'Confirm' },
      buttonConfirmDisabled: { type: Boolean, default: false },
      showCancelAction: { type: Boolean, default: false },
      hideActions: { type: Boolean, default: false },
      hideConfirmButton: { type: Boolean, default: false },
      hideCancelButton: { type: Boolean, default: false },
      elementClass: { type: String, default: '' }
    },
    emits: ['cancel', 'confirm'],
    setup(props, { slots, emit }) {
      return () => {
        const header = [h('h2', { class: 'oc-modal-title-text' }, props.title)]
        if (!props.hideCancelButton) {
          header.push(
            h(
              'button',
              {
                type: 'button',
                class: 'oc-modal-title-actions-cancel',
                'aria-label': 'Cancel',
                onClick: () => emit('cancel')
              },
              '×'
            )
          )
        }

        const actions = []
        if (!props.hideActions) {
          if (props.showCancelAction) {
            actions.push(
              h(
                'button',
                {
                  type: 'button',
                  class: 'oc-modal-body-actions-cancel',
                  onClick: () => emit('cancel')
                },
                // Hardcoded on purpose: the real component labels this button
                // from its own translations
                // (`cancelLabel = computed(() => $gettext('Cancel'))`, v8.3.0)
                // and takes no prop for it. A stub that translated it with the
                // app's gettext would let a test assert a string the app does
                // not own.
                'Cancel'
              )
            )
          }
          if (!props.hideConfirmButton) {
            actions.push(
              h(
                'button',
                {
                  type: 'button',
                  class: 'oc-modal-body-actions-confirm',
                  disabled: props.buttonConfirmDisabled,
                  // The real component refuses to emit while disabled, rather
                  // than relying on the browser swallowing the click.
                  onClick: () => {
                    if (!props.buttonConfirmDisabled) emit('confirm')
                  }
                },
                props.buttonConfirmText
              )
            )
          }
        }

        return h('div', { class: ['oc-modal', props.elementClass], role: 'dialog' }, [
          h('div', { class: 'oc-modal-title' }, header),
          // The real component renders the `content` slot, not the default
          // one, and every dialog in this app passes `<template #content>`.
          // A stub that only rendered the default slot would show an empty
          // body and let a test assert nothing while looking green.
          h('div', { class: 'oc-modal-body' }, (slots.content ?? slots.default)?.()),
          h('div', { class: 'oc-modal-body-actions' }, actions)
        ])
      }
    }
  })
}

export type Language = 'en' | 'es'

// Every wrapper is attached to the document and removed again after the test.
//
// Attaching is not optional here: jsdom only computes styles for elements that
// are in the document, so `isVisible()` on a detached tree reports true for an
// element `v-show` has set to `display: none`. A test asserting that something
// is hidden fails for the wrong reason, and - worse - a test asserting that
// something is visible passes no matter what, which is a green tick for a panel
// that shows nothing.
enableAutoUnmount(afterEach)

/**
 * Mounts a component with the host's globals in place.
 *
 * The language defaults to English, where `$gettext` returns the msgid, so an
 * assertion reads as the string in the source. Pass `'es'` to mount against the
 * real translation file, which is how a test can prove the Spanish wording of
 * something the user actually sees rather than only that a key exists.
 */
export function mountWithGettext<P extends Record<string, unknown>>(
  component: Component,
  props?: P,
  options: { language?: Language } = {}
): VueWrapper {
  const gettext = createGettext({
    availableLanguages: { en: 'English', es: 'Español' },
    defaultLanguage: options.language ?? 'en',
    translations,
    // A missing translation is reported by the parity test, not by noise in
    // every unrelated component run.
    silent: true
  })

  const host = document.createElement('div')
  document.body.appendChild(host)

  return mount(component, {
    props,
    attachTo: host,
    global: {
      plugins: [gettext],
      stubs
    }
  }) as VueWrapper
}

/** The text of every match, trimmed and with runs of whitespace collapsed, as
 *  a template spreads one sentence over several lines. */
export function textsOf(wrapper: VueWrapper, selector: string): string[] {
  return wrapper.findAll(selector).map((el) => el.text().replace(/\s+/g, ' ').trim())
}

/**
 * The confirmation a destructive action asks, now that it is `ConfirmDialog`
 * and no longer `window.confirm` (issue #74).
 *
 * A spy on `window.confirm` asserted the question and chose the answer in one
 * call. The dialog splits that in two, so these read the question off the
 * rendered modal and answer it by clicking, which is what a user does.
 */
export function confirmation(wrapper: VueWrapper) {
  // `.confirm-dialog`, not `.oc-modal`: a component can have a dialog of its
  // own open at the same time - AddressBookManager asks this from inside one -
  // and the first `.oc-modal` in the tree would be that one.
  const dialog = wrapper.find('.confirm-dialog')
  const asked = dialog.exists()
  const textOf = (selector: string) =>
    asked && dialog.find(selector).exists() ? dialog.find(selector).text() : null
  return {
    /** Whether a question is on screen at all. */
    asked,
    /** The question itself, which the dialog shows as its title. */
    question: textOf('.oc-modal-title-text'),
    /** The optional context under the question, absent on most of them. */
    detail: textOf('.confirm-detail'),
    accept: () => dialog.find('.oc-modal-body-actions-confirm').trigger('click'),
    decline: () => dialog.find('.oc-modal-body-actions-cancel').trigger('click')
  }
}
