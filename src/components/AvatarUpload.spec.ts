// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import AvatarUpload from './AvatarUpload.vue'
import { mountWithGettext } from '../test-utils/mount'

/**
 * The picture the user picks is resized and re-encoded here, in the browser,
 * and whatever comes out of this component is what ends up inside the vCard
 * for good. jsdom has neither image decoding nor a canvas, so both are stood
 * in for: the tests are about the decisions the component makes, not about
 * the pixels, which are the browser's job.
 */

type FakeImage = { onload: (() => void) | null; onerror: (() => void) | null; src: string }

let lastImage: FakeImage | null = null
/** Set before a test to make the stand-in image fail to decode. */
let imageFails = false
let naturalSize = { width: 1024, height: 512 }
let drawnAs: { w: number; h: number } | null = null
let encodedAs: { mime: string; quality: number } | null = null
/** Set before a test to make the canvas refuse a 2d context. */
let noContext = false

const OriginalImage = globalThis.Image

beforeEach(() => {
  lastImage = null
  imageFails = false
  naturalSize = { width: 1024, height: 512 }
  drawnAs = null
  encodedAs = null
  noContext = false

  class StubImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    width = 0
    height = 0
    private _src = ''
    get src() {
      return this._src
    }
    set src(value: string) {
      this._src = value
      this.width = naturalSize.width
      this.height = naturalSize.height
      // A real decode is asynchronous, and the component relies on that.
      queueMicrotask(() => (imageFails ? this.onerror?.() : this.onload?.()))
    }
  }
  globalThis.Image = StubImage as unknown as typeof Image
  // Keep a handle on the last one built, for the tests that inspect it.
  const built = globalThis.Image
  globalThis.Image = new Proxy(built, {
    construct(target, args) {
      const instance = Reflect.construct(target, args) as unknown as FakeImage
      lastImage = instance
      return instance as unknown as object
    }
  })

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    if (noContext) return null
    return {
      drawImage: (_img: unknown, _x: number, _y: number, w: number, h: number) => {
        drawnAs = { w, h }
      }
    } as unknown as CanvasRenderingContext2D
  } as unknown as typeof HTMLCanvasElement.prototype.getContext)

  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    (mime?: string, quality?: number) => {
      encodedAs = { mime: mime ?? '', quality: quality ?? 0 }
      return `data:${mime};base64,AAAA`
    }
  )
})

afterEach(() => {
  globalThis.Image = OriginalImage
  vi.restoreAllMocks()
})

function mountAvatar(modelValue = '', displayName = 'Ana Pérez') {
  return mountWithGettext(AvatarUpload, { modelValue, displayName })
}

type Wrapper = ReturnType<typeof mountAvatar>

/** Every value the component assigned to the file input, newest last. */
let inputWrites: string[] = []

/** Hand the component a file the way the hidden input does. */
async function pick(w: Wrapper, type: string, name = 'face.jpg') {
  const file = new File(['binary'], name, { type })
  const input = w.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  // A file input's `value` cannot be read back as anything but the empty
  // string, and assigning to it throws, so asserting on it proves nothing.
  // The writes are recorded instead.
  inputWrites = []
  Object.defineProperty(input.element, 'value', {
    configurable: true,
    get: () => '',
    set: (v: string) => inputWrites.push(v)
  })
  await input.trigger('change')
  await vi.waitFor(() => expect(lastImage?.src).toBeTruthy())
  await nextTick()
  await nextTick()
}

/** The data URI the component emitted, if it emitted one. */
function emitted(w: Wrapper): string | undefined {
  const events = w.emitted('update:modelValue')
  return events?.[events.length - 1][0] as string | undefined
}

describe('AvatarUpload', () => {
  it('shows initials when there is no picture', () => {
    const wrapper = mountAvatar('', 'Ana Pérez')

    expect(wrapper.find('.avatar-initials').text()).toBe('AP')
    expect(wrapper.find('.avatar-img').exists()).toBe(false)
  })

  it('takes the first and last initial, not the first two words', () => {
    expect(mountAvatar('', 'Ana María Pérez Ruiz').find('.avatar-initials').text()).toBe('AR')
  })

  it('falls back to the first two letters of a single name', () => {
    expect(mountAvatar('', 'Prince').find('.avatar-initials').text()).toBe('PR')
  })

  it('does not crash on a contact with no name at all', () => {
    // Every client has cards like this, and the edit dialog mounts this
    // component before anything has been typed into it.
    const wrapper = mountAvatar('', '')

    expect(wrapper.find('.avatar-initials').text()).toBe('')
    expect(wrapper.find('.avatar-preview').exists()).toBe(true)
  })

  it('gives the same name the same colour every time', () => {
    const colour = (name: string) =>
      mountAvatar('', name).find('.avatar-preview').attributes('style')

    // The colour is an identity cue in a long list: a name that changes
    // colour between renders is worse than no colour.
    expect(colour('Ana Pérez')).toBe(colour('Ana Pérez'))
    expect(colour('Ana Pérez')).not.toBe(colour('Bruno Díaz'))
  })

  it('shows the picture instead of the initials once there is one', () => {
    const wrapper = mountAvatar('data:image/png;base64,AAAA', 'Ana Pérez')

    expect(wrapper.find('.avatar-img').attributes('src')).toBe('data:image/png;base64,AAAA')
    expect(wrapper.find('.avatar-initials').exists()).toBe(false)
    // And the colour is not painted behind an opaque image.
    expect(wrapper.find('.avatar-preview').attributes('style')).toBeFalsy()
  })

  it('offers to remove the picture only when there is one', () => {
    expect(mountAvatar('', 'Ana').find('.avatar-remove').exists()).toBe(false)
    expect(mountAvatar('data:image/png;base64,AAAA', 'Ana').find('.avatar-remove').exists()).toBe(
      true
    )
  })

  it('clears the picture when it is removed', async () => {
    const wrapper = mountAvatar('data:image/png;base64,AAAA', 'Ana')

    await wrapper.find('.avatar-remove').trigger('click')

    expect(emitted(wrapper)).toBe('')
  })

  it('shrinks a large picture to fit the long side', async () => {
    naturalSize = { width: 1024, height: 512 }
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    // 256 is the cap, and the aspect ratio has to survive it: a stretched
    // face is not a smaller face.
    expect(drawnAs).toEqual({ w: 256, h: 128 })
    expect(emitted(wrapper)).toBeTruthy()
  })

  it('leaves a small picture at its own size rather than blowing it up', async () => {
    naturalSize = { width: 64, height: 48 }
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    expect(drawnAs).toEqual({ w: 64, h: 48 })
  })

  it.each([
    [
      { width: 3000, height: 2 },
      { w: 256, h: 1 }
    ],
    [
      { width: 2, height: 3000 },
      { w: 1, h: 256 }
    ]
  ])('keeps at least one pixel of a very thin picture (%o)', async (size, drawn) => {
    // A canvas with no width or height encodes to "data:,", which is no picture.
    naturalSize = size
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    expect(drawnAs).toEqual(drawn)
  })

  it('keeps a PNG a PNG, so transparency does not become a black box', async () => {
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/png', 'face.png')

    expect(encodedAs?.mime).toBe('image/png')
    expect(emitted(wrapper)).toContain('data:image/png')
  })

  it('keeps WebP transparency too', async () => {
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/webp', 'face.webp')

    expect(encodedAs?.mime).toBe('image/png')
  })

  it('sends a photograph as JPEG, where the alpha channel is only weight', async () => {
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    expect(encodedAs?.mime).toBe('image/jpeg')
    expect(encodedAs?.quality).toBe(0.9)
  })

  it('says so when the file is not an image it can decode', async () => {
    imageFails = true
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg', 'broken.jpg')

    expect(wrapper.find('.avatar-error').text()).toBe('Invalid image file.')
    // And the contact keeps whatever it had: a failed upload is not a removal.
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('says so when the picture cannot be processed at all', async () => {
    noContext = true
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    expect(wrapper.find('.avatar-error').text()).toBe('Could not process image.')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('replaces the hint with the error, and not the other way round', async () => {
    imageFails = true
    const wrapper = mountAvatar()
    expect(wrapper.find('.avatar-hint').exists()).toBe(true)

    await pick(wrapper, 'image/jpeg')

    expect(wrapper.find('.avatar-hint').exists()).toBe(false)
  })

  it('empties the file input so the same file can be picked twice', async () => {
    const wrapper = mountAvatar()

    await pick(wrapper, 'image/jpeg')

    // Without this, cropping the file and picking it again does nothing,
    // because the input never fires change for an unchanged value.
    expect(inputWrites).toContain('')
  })

  it('can be opened from the keyboard, not only by clicking the circle', async () => {
    const wrapper = mountAvatar()
    const input = wrapper.find('input[type="file"]')
    const click = vi.spyOn(input.element as HTMLInputElement, 'click')

    await wrapper.find('.avatar-preview').trigger('keydown.enter')
    expect(click).toHaveBeenCalledOnce()

    await wrapper.find('.avatar-preview').trigger('keydown.space')
    expect(click).toHaveBeenCalledTimes(2)
  })
})
