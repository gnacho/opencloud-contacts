import { ref, computed, watch, onMounted, onBeforeUnmount, type Ref } from 'vue'

/**
 * Which slice of a long list is worth putting in the DOM.
 *
 * Measured in Chrome with the app's own row markup, a book of 5000 contacts
 * costs 454 ms of layout before the first paint and 39 ms a frame to scroll;
 * 10000 costs 802 ms and 73 ms a frame. `content-visibility: auto` does not
 * help, and not by a little: a `table-row` cannot take `contain: size`, because
 * the table layout algorithm has to measure every row to resolve the column
 * widths. So the rows have to stop existing instead.
 *
 * This is deliberately the simplest thing that works: rows of one known height,
 * a window computed from `scrollTop`, and two spacers holding the scrollbar at
 * the size it would have had. No measuring of individual rows, no cache of
 * offsets, no resize observer per row. The price is that the rows have to be
 * uniform, which the caller enforces with CSS when it turns this on.
 */

/** Rows above and below the viewport, so a scroll does not show empty space. */
const OVERSCAN = 8

export interface VirtualRows {
  /** First row index to render. */
  start: Ref<number>
  /** One past the last row index to render. */
  end: Ref<number>
  /** Pixel height of the spacer standing in for the rows above. */
  padTop: Ref<number>
  /** Pixel height of the spacer standing in for the rows below. */
  padBottom: Ref<number>
}

export function useVirtualRows(options: {
  /** How many rows the list has in total. */
  total: Ref<number>
  /** Height of one row in pixels. Rows must all be this tall. */
  rowHeight: Ref<number> | number
  /** The scrolling element the rows live in. */
  viewport: Ref<HTMLElement | null>
  /** When false, the whole list is rendered and nothing is observed. */
  enabled: Ref<boolean>
  /**
   * Called before each reading of the viewport, for callers whose row height or
   * row contents depend on how wide it is - a grid of cards fits a different
   * number per row at a different width, so both of those change with it.
   */
  onRead?: () => void
}): VirtualRows {
  const scrollTop = ref(0)
  const viewportHeight = ref(0)
  const height = computed(() =>
    typeof options.rowHeight === 'number' ? options.rowHeight : options.rowHeight.value
  )

  const start = computed(() => {
    if (!options.enabled.value) return 0
    // Clamped to the list, because the scroll position can outlive the rows it
    // referred to: a search that cuts 5000 matches down to 12 while scrolled to
    // the bottom leaves a `scrollTop` pointing past the end, and an unclamped
    // window would start after the last row and render nothing at all.
    const last = Math.max(0, options.total.value - 1)
    const firstVisible = Math.min(Math.floor(scrollTop.value / height.value), last)
    return Math.max(0, firstVisible - OVERSCAN)
  })

  const end = computed(() => {
    if (!options.enabled.value) return options.total.value
    // A viewport of zero happens before the first measurement and in any
    // environment that does not lay out. Rendering one screenful of rows is
    // wrong in the cheap direction; rendering none would show an empty table
    // and never recover, because nothing would ever fire a scroll.
    const rowsOnScreen = Math.ceil((viewportHeight.value || height.value * 20) / height.value)
    return Math.min(options.total.value, start.value + rowsOnScreen + OVERSCAN * 2)
  })

  const padTop = computed(() => start.value * height.value)
  const padBottom = computed(() => Math.max(0, (options.total.value - end.value) * height.value))

  function readViewport() {
    const el = options.viewport.value
    if (!el) return
    options.onRead?.()
    scrollTop.value = el.scrollTop
    viewportHeight.value = el.clientHeight
  }

  let observer: ResizeObserver | null = null
  /**
   * The element currently listened to.
   *
   * Kept so that attaching twice to the same element cannot happen. It would:
   * the ref is filled during the first render, which queues the watcher below,
   * and that job is flushed on the next change of anything - by which time
   * `onMounted` has already attached. The duplicate scroll listener is
   * harmless, because the DOM drops an identical one, but the second
   * `ResizeObserver` would overwrite the first and leave it observing forever.
   */
  let attached: HTMLElement | null = null

  function attach() {
    const el = options.viewport.value
    if (!el) return
    attached = el
    el.addEventListener('scroll', readViewport, { passive: true })
    // The window is not the only thing that resizes it: the selection bar
    // appearing above the table changes its height without a scroll or a
    // window resize, and a stale height renders too few rows.
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(readViewport)
      observer.observe(el)
    }
    readViewport()
  }

  /**
   * Let go of an element.
   *
   * Takes the element rather than reading the ref, because the one to let go of
   * is the previous one: by the time a replacement is noticed, the ref already
   * holds the new element and removing a listener from that would leave the
   * listener on the old one and take the new one's away.
   */
  function detachFrom(el: HTMLElement | null) {
    el?.removeEventListener('scroll', readViewport)
    observer?.disconnect()
    observer = null
    attached = null
  }

  onMounted(attach)
  onBeforeUnmount(() => detachFrom(options.viewport.value))
  // A `v-if` on the table can take the element away and bring back a different
  // one. This also fires once for the element `onMounted` already attached to,
  // which is what the first condition is for.
  watch(options.viewport, (el, old) => {
    if (el === attached) return
    detachFrom(old ?? null)
    if (el) attach()
  })

  // Shortening the list can leave the scroll position past the end of it - a
  // search that goes from 5000 matches to 12 while scrolled to the bottom. The
  // browser clamps `scrollTop` itself but does not fire a scroll event for it,
  // so without this the window would be computed from a position that no
  // longer exists and the table would render nothing.
  watch(options.total, () => {
    // After a frame, so the browser has clamped `scrollTop` first. Where there
    // is no frame to wait for there is no clamping either, and reading now is
    // the whole of what can be done.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(readViewport)
    else readViewport()
  })

  return { start, end, padTop, padBottom }
}
