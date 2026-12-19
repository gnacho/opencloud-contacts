// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { useVirtualRows, type VirtualRows } from './useVirtualRows'

const ROW = 64
const VIEWPORT = 900

/**
 * jsdom lays nothing out, so `scrollTop` and `clientHeight` are zero forever
 * and no scroll event is ever fired by anything. Both are defined on the
 * element and the event is dispatched by hand, which is exactly what the
 * browser would do and nothing more.
 */
function scrollTo(el: HTMLElement, top: number, clientHeight = VIEWPORT): void {
  Object.defineProperty(el, 'scrollTop', { value: top, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true })
  el.dispatchEvent(new Event('scroll'))
}

function harness(options: { total: number; enabled?: boolean; measured?: boolean }) {
  const total = ref(options.total)
  const enabled = ref(options.enabled ?? true)
  const viewport = ref<HTMLElement | null>(null)
  let rows: VirtualRows | null = null

  const wrapper = mount(
    defineComponent({
      setup() {
        rows = useVirtualRows({ total, rowHeight: ROW, viewport, enabled })
        return () => h('div', { ref: viewport })
      }
    }),
    { attachTo: document.body }
  )

  const el = wrapper.element as HTMLElement
  // A viewport with a height, which is the normal state of affairs; the case
  // where it has none is its own test.
  if (options.measured !== false) scrollTo(el, 0)

  return { wrapper, el, total, enabled, rows: rows as unknown as VirtualRows }
}

/** The scrollbar has to stay the size it would have been with every row in. */
function fullHeight(r: VirtualRows): number {
  return r.padTop.value + (r.end.value - r.start.value) * ROW + r.padBottom.value
}

describe('the window of rows', () => {
  it('renders the whole list when it is switched off', () => {
    const { rows, el } = harness({ total: 10_000, enabled: false })
    scrollTo(el, 6400)

    expect(rows.start.value).toBe(0)
    expect(rows.end.value).toBe(10_000)
    expect(rows.padTop.value).toBe(0)
    expect(rows.padBottom.value).toBe(0)
  })

  it('renders a screenful plus the overscan at the top of the list', () => {
    const { rows } = harness({ total: 10_000 })

    expect(rows.start.value).toBe(0)
    // A 900px viewport of 64px rows is 15 rows, and the overscan is added on
    // both sides even at the top, where only one of them can be used.
    expect(rows.end.value).toBe(15 + 16)
    expect(rows.padTop.value).toBe(0)
    expect(rows.padBottom.value).toBe((10_000 - 31) * ROW)
  })

  it('follows the scroll, keeping rows above and below the viewport', () => {
    const { rows, el } = harness({ total: 10_000 })

    scrollTo(el, 100 * ROW)

    // Eight rows above the first visible one, so a scroll of less than that
    // shows rows rather than blank space.
    expect(rows.start.value).toBe(92)
    expect(rows.end.value).toBe(92 + 15 + 16)
    expect(rows.padTop.value).toBe(92 * ROW)
  })

  it('keeps the scrollbar the size the whole list would make it', () => {
    const { rows, el } = harness({ total: 10_000 })

    for (const top of [0, 64, 6400, 320_000, 639_000]) {
      scrollTo(el, top)
      expect(fullHeight(rows)).toBe(10_000 * ROW)
    }
  })

  it('renders to the end of a list shorter than the viewport', () => {
    const { rows } = harness({ total: 4 })

    expect(rows.start.value).toBe(0)
    expect(rows.end.value).toBe(4)
    expect(rows.padBottom.value).toBe(0)
  })

  it('still renders rows when the list shrinks under a scrolled position', () => {
    // What a search does: 5000 matches become 12 while scrolled to the bottom.
    // The browser clamps `scrollTop` and fires nothing, so the window is
    // computed from a position that no longer exists.
    const { rows, el, total } = harness({ total: 5000 })
    scrollTo(el, 4000 * ROW)
    expect(rows.start.value).toBe(3992)

    total.value = 12

    expect(rows.end.value).toBeGreaterThan(rows.start.value)
    expect(rows.end.value).toBe(12)
    expect(fullHeight(rows)).toBe(12 * ROW)
  })

  it('re-reads the position the browser clamped for it', async () => {
    // The other half of a list that shrinks: the browser clamps `scrollTop` to
    // what the shorter content allows and fires no scroll event for having done
    // it, so a window computed from the remembered position would sit at the
    // end of a list the user is now looking at the top of.
    const { rows, el, total } = harness({ total: 5000 })
    scrollTo(el, 4000 * ROW)
    expect(rows.start.value).toBe(3992)

    total.value = 12
    Object.defineProperty(el, 'scrollTop', { value: 0, configurable: true })
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(rows.start.value).toBe(0)
  })

  it('renders something before the viewport has a measured height', () => {
    // The first render happens before any layout, and in jsdom there is never
    // any: `clientHeight` is zero. Rendering nothing would show an empty table
    // that no scroll event would ever come to fix, since nothing scrolls an
    // empty table.
    const { rows } = harness({ total: 10_000, measured: false })

    expect(rows.start.value).toBe(0)
    expect(rows.end.value).toBeGreaterThan(0)
    expect(fullHeight(rows)).toBe(10_000 * ROW)
  })

  it('measures the viewport on mount, before anything scrolls it', () => {
    // Nothing fires a scroll on a list that has just appeared, so a window
    // computed from an unread viewport would stay at its assumed size - 20 rows
    // here - until the user touched it.
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => VIEWPORT
    })

    try {
      const { rows } = harness({ total: 10_000, measured: false })

      // 900px of 64px rows is 15, not the 20 of the fallback.
      expect(rows.end.value).toBe(15 + 16)
    } finally {
      if (height) Object.defineProperty(HTMLElement.prototype, 'clientHeight', height)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
    }
  })

  it('follows the viewport when the element is replaced', async () => {
    // A component can throw its table away and render another one - a `v-if`
    // between the list and an empty state does exactly that - and the ref then
    // points at an element nothing is listening to.
    const total = ref(10_000)
    const enabled = ref(true)
    const viewport = ref<HTMLElement | null>(null)
    const key = ref(0)
    let rows: VirtualRows | null = null

    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener')
    const wrapper = mount(
      defineComponent({
        setup() {
          rows = useVirtualRows({ total, rowHeight: ROW, viewport, enabled })
          return () => h('div', { ref: viewport, key: key.value })
        }
      }),
      { attachTo: document.body }
    )
    const handler = add.mock.calls.find((call) => call[0] === 'scroll')?.[1]
    add.mockRestore()

    const abandoned = wrapper.element as HTMLElement
    const off = vi.spyOn(abandoned, 'removeEventListener')

    key.value = 1
    await wrapper.vm.$nextTick()
    const replaced = wrapper.element as HTMLElement
    scrollTo(replaced, 100 * ROW)

    expect(replaced).not.toBe(abandoned)
    expect((rows as unknown as VirtualRows).start.value).toBe(92)
    // And the one it left behind is let go of, rather than kept alive by a
    // listener holding this closure.
    expect(off).toHaveBeenCalledWith('scroll', handler)
  })

  it('re-reads the viewport when it is resized without being scrolled', async () => {
    // The selection bar appears above the table and shortens it without a
    // scroll or a window resize, and a stale height renders too few rows.
    // jsdom has no ResizeObserver, so this is the smallest thing that is one.
    let notify: (() => void) | null = null
    let observed: unknown = null
    let built = 0
    let disconnected = false
    const original = (globalThis as Record<string, unknown>).ResizeObserver
    ;(globalThis as Record<string, unknown>).ResizeObserver = class {
      constructor(cb: () => void) {
        built += 1
        notify = cb
      }
      observe(target: unknown) {
        observed = target
      }
      disconnect() {
        disconnected = true
      }
    }

    try {
      const { rows, el, wrapper, total } = harness({ total: 10_000 })
      const before = rows.end.value

      // Observing the viewport is the part that makes the callback arrive at
      // all; a callback nothing is wired to would pass the assertion below.
      expect(observed).toBe(el)

      Object.defineProperty(el, 'clientHeight', { value: VIEWPORT * 3, configurable: true })
      notify?.()

      expect(rows.end.value).toBeGreaterThan(before)

      // One per element, and only one. The watcher on the element is queued by
      // the first render and flushed on the next change of anything, which is
      // simulated here; attaching twice would leave the first observer running
      // on an element this composable has stopped answering for.
      total.value = 9000
      await wrapper.vm.$nextTick()
      expect(built).toBe(1)

      wrapper.unmount()
      expect(disconnected).toBe(true)
    } finally {
      ;(globalThis as Record<string, unknown>).ResizeObserver = original
    }
  })

  it('stops listening when the component goes away', () => {
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener')
    const { rows, el, wrapper } = harness({ total: 10_000 })
    const handler = add.mock.calls.find((call) => call[0] === 'scroll')?.[1]
    add.mockRestore()

    scrollTo(el, 100 * ROW)
    expect(rows.start.value).toBe(92)

    const off = vi.spyOn(el, 'removeEventListener')
    wrapper.unmount()

    // Against that exact handler, and not merely against `'scroll'`: unmounting
    // sweeps every event name off the element anyway, so "a scroll listener was
    // removed" is true whether or not this composable removed its own. And it
    // has to be asserted on the element rather than through the window, because
    // the window of an unmounted component is not observable from outside it.
    expect(handler).toBeTypeOf('function')
    expect(off).toHaveBeenCalledWith('scroll', handler)
  })
})
