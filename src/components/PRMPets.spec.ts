// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PRMPets from './PRMPets.vue'
import { mountWithGettext, textsOf, confirmation } from '../test-utils/mount'
import type { PRMPet } from '../types/prm'

const pet = (over: Partial<PRMPet> = {}): PRMPet => ({
  id: 1,
  book: 'personal',
  contact: 'uid-1',
  name: 'Laika',
  species: 'dog',
  born: null,
  died: null,
  created_at: 1700000000,
  updated_at: 1700000000,
  ...over
})

const served = (...slugs: string[]) => slugs.map((slug) => ({ slug }))

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('PRMPets', () => {
  it('builds the picker from the served catalogue, with other pinned last', () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [],
      species: served('other', 'dog', 'cat')
    })

    expect(textsOf(wrapper, '.prm-species option')).toEqual(['Cat', 'Dog', 'Other'])
  })

  it('offers a species this build has no wording for', () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [],
      // A newer backend serving a species this build does not know must still
      // be usable: the slug renders as itself rather than as a blank option.
      species: served('dog', 'axolotl')
    })

    expect(textsOf(wrapper, '.prm-species option')).toEqual(['axolotl', 'Dog'])
  })

  it('falls back to the known list before the catalogue arrives', () => {
    const wrapper = mountWithGettext(PRMPets, { pets: [], species: [] })

    const options = textsOf(wrapper, '.prm-species option')
    expect(options).toHaveLength(9)
    expect(options.at(-1)).toBe('Other')
  })

  it('puts living pets before the ones that have died', () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [
        pet({ id: 1, name: 'Gone', died: { year: 2020, month: 3, day: 2 }, created_at: 3 }),
        pet({ id: 2, name: 'Here', created_at: 1 })
      ],
      species: served('dog')
    })

    expect(textsOf(wrapper, '.prm-pet-name')).toEqual(['Here', 'Gone'])
    expect(wrapper.findAll('.prm-pet')[1].classes()).toContain('prm-pet--gone')
  })

  it('shows an age for a living pet and never for one that has died', () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [
        pet({ id: 1, name: 'Here', born: { year: 2019, month: 1, day: 1 }, created_at: 2 }),
        pet({
          id: 2,
          name: 'Gone',
          born: { year: 2010, month: 1, day: 1 },
          died: { year: 2020, month: 6, day: 1 },
          created_at: 1
        })
      ],
      species: served('dog')
    })

    const metas = textsOf(wrapper, '.prm-pet-meta')
    expect(metas[0]).toMatch(/years old/)
    // The age of a dead pet would be the age it would be now, which is not a
    // fact anybody wants to read on a memorial line.
    expect(metas[1]).not.toMatch(/years old/)
    expect(metas[1]).toContain('died')
  })

  it('says when a pet was born instead of its age when the year is unknown', () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [pet({ born: { year: null, month: 5, day: 4 } })],
      species: served('dog')
    })

    const meta = wrapper.find('.prm-pet-meta').text()
    expect(meta).toContain('born')
    expect(meta).toContain('May 4')
    expect(meta).not.toMatch(/years old/)
  })

  it('sends a birthday with no year as a date whose year is null', async () => {
    const wrapper = mountWithGettext(PRMPets, { pets: [], species: served('dog', 'cat') })

    await wrapper.find('[aria-label="Name"]').setValue('Nube')
    await wrapper.find('[aria-label="Born"]').setValue('2020-05-04')
    await wrapper.findAll('.prm-check input')[0].setValue(true)
    await wrapper.find('form').trigger('submit')

    // An adopted animal often has a known day and no known year, and a date
    // input cannot express that, so the checkbox drops the year the browser
    // forced the user to type.
    expect(wrapper.emitted('add')?.[0]).toEqual([
      {
        name: 'Nube',
        species: 'dog',
        breed: '',
        born: { year: null, month: 5, day: 4 },
        died: null
      }
    ])
  })

  it('refuses a death before a birth when both years are known', async () => {
    const wrapper = mountWithGettext(PRMPets, { pets: [], species: served('dog') })

    await wrapper.find('[aria-label="Name"]').setValue('Nube')
    await wrapper.find('[aria-label="Born"]').setValue('2020-05-04')
    await wrapper.find('[aria-label="Died"]').setValue('2019-05-04')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.find('.prm-error').text()).toContain('cannot die before it was born')
    expect(wrapper.emitted('add')).toBeUndefined()
  })

  it('accepts that pair when a year is missing, because the order is unknowable', async () => {
    const wrapper = mountWithGettext(PRMPets, { pets: [], species: served('dog') })

    await wrapper.find('[aria-label="Name"]').setValue('Nube')
    await wrapper.find('[aria-label="Born"]').setValue('2020-05-04')
    await wrapper.findAll('.prm-check input')[0].setValue(true)
    await wrapper.find('[aria-label="Died"]').setValue('2019-05-04')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.find('.prm-error').exists()).toBe(false)
    expect(wrapper.emitted('add')).toHaveLength(1)
  })

  it('loads a pet back into the form, including the unknown year', async () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [
        pet({
          name: 'Nube',
          species: 'cat',
          breed: 'siamese',
          born: { year: null, month: 5, day: 4 },
          // No field in this form, and the endpoint replaces the row: editing
          // the breed deleted what another client had written here (#234).
          note: 'Le da miedo la aspiradora'
        })
      ],
      species: served('dog', 'cat')
    })

    await wrapper.find('[aria-label="Edit"]').trigger('click')

    expect((wrapper.find('[aria-label="Name"]').element as HTMLInputElement).value).toBe('Nube')
    expect((wrapper.find('.prm-species').element as HTMLSelectElement).value).toBe('cat')
    expect((wrapper.find('[aria-label="Breed"]').element as HTMLInputElement).value).toBe('siamese')
    const yearUnknown = wrapper.findAll('.prm-check input')[0].element as HTMLInputElement
    expect(yearUnknown.checked).toBe(true)

    // Saving it back must not invent the year the date input had to show.
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('edit')?.[0]?.[1]).toMatchObject({
      born: { year: null, month: 5, day: 4 },
      note: 'Le da miedo la aspiradora'
    })
  })

  it('names the pet in the delete confirmation', async () => {
    const wrapper = mountWithGettext(PRMPets, {
      pets: [pet({ name: 'Laika' })],
      species: served('dog')
    })
    await wrapper.find('[aria-label="Delete"]').trigger('click')
    expect(confirmation(wrapper).question).toContain('Laika')

    await confirmation(wrapper).accept()
    expect(wrapper.emitted('remove')?.[0]).toEqual([1])
  })

  it('shows the species in Spanish when the app is in Spanish', () => {
    const wrapper = mountWithGettext(
      PRMPets,
      { pets: [pet({ species: 'cat' })], species: served('cat', 'other') },
      { language: 'es' }
    )

    expect(wrapper.find('.prm-pet-meta').text()).toContain('Gato')
    expect(textsOf(wrapper, '.prm-species option')).toEqual(['Gato', 'Otro'])
  })
})

// ---------------------------------------------------------------------------
// Issue #93: a pet's age was one string for every count, so a one-year-old dog
// was "1 years old".
// ---------------------------------------------------------------------------

describe('PRMPets - the age of a pet', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-20T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const metaOf = (bornYear: number, language: 'en' | 'es' = 'en') =>
    mountWithGettext(
      PRMPets,
      { pets: [pet({ born: { year: bornYear, month: 1, day: 1 } })], species: served('dog') },
      { language }
    )
      .find('.prm-pet-meta')
      .text()

  it('says one year old, not "1 years old"', () => {
    expect(metaOf(2025)).toContain('1 year old')
    expect(metaOf(2025, 'es')).toContain('1 año')
  })

  it('still says years for more than one', () => {
    expect(metaOf(2020)).toContain('6 years old')
    expect(metaOf(2020, 'es')).toContain('6 años')
  })
})
