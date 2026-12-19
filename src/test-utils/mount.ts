/*
 * This file is a bag of stand-ins for the host's global components, so two of
 * the Vue rules do not apply to it: there is deliberately more than one
 * component here, and each is named after the custom element it stands in for
 * (`oc-modal`, not `OcModal`), because the name is what the templates look up.
 */
/* eslint-disable vue/one-component-per-file, vue/component-definition-name-casing */
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import { createGettext } from 'vue3-gettext'

import translations from '../../l10n/translations.json'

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
/**
 * `oc-modal` is the root element of every dialog, so without a stub a dialog
 * mounts to nothing and cannot be tested at all.
 *
 * It renders the title and the two footer buttons the host's modal provides,
 * because they are not part of the dialog's own template: the confirm button
 * is what calls `save`, and testing a save by invoking the method instead
 * would stop proving that the button is wired to it or that
 * `button-confirm-disabled` keeps it from being pressed twice.
 *
 * It is a stand-in written from how this app uses the real component, not a
 * copy of it: it is deliberately thin, and whatever it does not model, a test
 * cannot claim to cover.
 */
const ocModal: Component = defineComponent({
  name: 'oc-modal',
  props: {
    title: { type: String, default: '' },
    buttonCancelText: { type: String, default: 'Cancel' },
    buttonConfirmText: { type: String, default: 'Confirm' },
    buttonConfirmDisabled: { type: Boolean, default: false }
  },
  emits: ['cancel', 'confirm'],
  setup(props, { slots, emit }) {
    return () =>
      h('div', { class: 'oc-modal' }, [
        h('h2', { class: 'oc-modal-title' }, props.title),
        // The dialogs fill the `content` slot, which is the real component's
        // name for its body; the default slot is accepted too so a stub user
        // cannot silently render nothing.
        h('div', { class: 'oc-modal-body' }, [slots.content?.(), slots.default?.()]),
        h('div', { class: 'oc-modal-footer' }, [
          h(
            'button',
            { class: 'oc-modal-cancel', type: 'button', onClick: () => emit('cancel') },
            props.buttonCancelText
          ),
          h(
            'button',
            {
              class: 'oc-modal-confirm',
              type: 'button',
              disabled: props.buttonConfirmDisabled,
              onClick: () => {
                // A disabled button does not fire a click in a browser, and
                // jsdom agrees, but the handler is guarded anyway so a test
                // that calls trigger('click') on it cannot pass what the
                // browser would refuse.
                if (!props.buttonConfirmDisabled) emit('confirm')
              }
            },
            props.buttonConfirmText
          )
        ])
      ])
  }
})

const stubs: Record<string, Component> = {
  'oc-modal': ocModal,
  'oc-button': passthrough('button', 'oc-button'),
  'oc-icon': passthrough('span', 'oc-icon'),
  'oc-spinner': passthrough('span', 'oc-spinner'),
  'oc-text-input': passthrough('input', 'oc-text-input')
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
