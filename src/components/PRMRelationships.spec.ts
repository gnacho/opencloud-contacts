// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import PRMRelationships from './PRMRelationships.vue'
import { mountWithGettext, textsOf } from '../test-utils/mount'
import type { PRMRelationship, RelationshipType } from '../types/prm'

/**
 * Phase 2 shipped this component with its helpers tested and its wiring not.
 * What is checked here is what only exists once it is rendered: which groups
 * come first, what the picker contains, and that editing a row cannot change
 * who the relationship is with.
 */

const rel = (over: Partial<PRMRelationship> = {}): PRMRelationship => ({
  id: 1,
  book: 'personal',
  contact: 'uid-me',
  other: 'uid-1',
  type: 'sibling',
  group: 'family',
  reverse: false,
  created_at: 1,
  updated_at: 1,
  ...over
})

const types: RelationshipType[] = [
  { slug: 'colleague', inverse: 'colleague', group: 'work' },
  { slug: 'parent', inverse: 'child', group: 'family' },
  { slug: 'child', inverse: 'parent', group: 'family' },
  { slug: 'friend', inverse: 'friend', group: 'friendship' }
]

const contacts = [
  { uid: 'uid-me', displayName: 'Me' },
  { uid: 'uid-1', displayName: 'Ana' },
  { uid: 'uid-2', displayName: 'Bruno' }
]

const base = { relationships: [] as PRMRelationship[], types, contacts, uid: 'uid-me' }

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('PRMRelationships', () => {
  it('lists the rows grouped, closest circle first', () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [
        rel({ id: 1, other: 'uid-2', type: 'colleague', group: 'work' }),
        rel({ id: 2, other: 'uid-1', type: 'friend', group: 'friendship' }),
        rel({ id: 3, other: 'uid-1', type: 'partner', group: 'romantic' }),
        rel({ id: 4, other: 'uid-1', type: 'parent', group: 'family' })
      ]
    })

    // Not the order they arrived in, and not alphabetical: family, romantic,
    // friendship, work, other, which is the panel's one fixed order. The
    // romantic group is in this list on purpose, because without it the fixed
    // order and the alphabetical one happen to agree and the test proves
    // nothing.
    expect(textsOf(wrapper, '.prm-rel-group-title')).toEqual([
      'Family',
      'Partner',
      'Friends',
      'Work'
    ])
  })

  it('sorts the rows of a group by the name on screen, not by the UID', () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [
        rel({ id: 1, other: 'uid-2' }),
        rel({ id: 2, other: 'uid-1' }),
        rel({ id: 3, other: undefined, other_name: 'Álvaro' })
      ]
    })

    expect(textsOf(wrapper, '.prm-rel-name')).toEqual(['Álvaro', 'Ana', 'Bruno'])
  })

  it('keeps the contact in view out of its own picker', () => {
    const wrapper = mountWithGettext(PRMRelationships, { ...base })

    const options = textsOf(wrapper, '.prm-rel-field select option')
    expect(options).toContain('Ana')
    expect(options).not.toContain('Me')
  })

  it('offers the catalogue as groups, in the panel order, with the first one picked', () => {
    const wrapper = mountWithGettext(PRMRelationships, { ...base })

    const picker = wrapper.findAll('.prm-rel-field select')[1]
    expect(picker.findAll('optgroup').map((g) => g.attributes('label'))).toEqual([
      'Family',
      'Friends',
      'Work'
    ])
    // Never blank: a submit button enabled over an empty type is a 400.
    expect((picker.element as HTMLSelectElement).value).toBe('child')
  })

  it('swaps the picker for a text field for someone not in the address book', async () => {
    const wrapper = mountWithGettext(PRMRelationships, { ...base })

    const who = () => wrapper.findAll('.prm-rel-field')[0]
    expect(who().find('select').exists()).toBe(true)
    await wrapper.find('.prm-check input').setValue(true)

    // The module cannot create a vCard, so a relative who is not in the book
    // is recorded as text instead of being refused. Only the "who" field
    // changes: the type picker is a picker either way.
    expect(who().find('select').exists()).toBe(false)
    expect(wrapper.findAll('.prm-rel-field')[1].find('select').exists()).toBe(true)
    const field = who().find('input[type="text"]')
    expect(field.exists()).toBe(true)

    await field.setValue('  Grandma  ')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')?.[0]).toEqual([
      { other_name: 'Grandma', type: 'child', note: '' }
    ])
  })

  it('will not submit until the other end is chosen', async () => {
    const wrapper = mountWithGettext(PRMRelationships, { ...base })

    const submit = wrapper.find('button[type="submit"]').element as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')).toBeUndefined()

    await wrapper.find('.prm-rel-field select').setValue('uid-1')
    expect((wrapper.find('button[type="submit"]').element as HTMLButtonElement).disabled).toBe(
      false
    )
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('add')?.[0]).toEqual([{ other: 'uid-1', type: 'child', note: '' }])
  })

  it('does not let an edit change who the relationship is with', async () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [rel({ other: 'uid-1', type: 'parent', note: 'lives nearby' })]
    })

    await wrapper.find('[aria-label="Edit"]').trigger('click')
    // The "not in this address book" switch disappears while editing: moving a
    // relationship to a different person is a different relationship, and the
    // backend keys the row on both ends.
    expect(wrapper.find('.prm-check').exists()).toBe(false)

    await wrapper.findAll('.prm-rel-form input[type="text"]')[0].setValue('still nearby')
    await wrapper.find('form').trigger('submit')

    const edited = wrapper.emitted('edit')?.[0]
    expect(edited?.[0]).toBe(1)
    expect(edited?.[1]).toEqual({ type: 'parent', note: 'still nearby' })
    expect(edited?.[1]).not.toHaveProperty('other')
    expect(edited?.[1]).not.toHaveProperty('other_name')
  })

  it('shows a relationship to a contact that is no longer there, rather than hiding it', () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [rel({ other: 'uid-gone' })]
    })

    // Hiding it would hide exactly what the orphan scan reports, and the user
    // could not delete what they cannot see.
    expect(wrapper.find('.prm-rel-name--missing').text()).toBe(
      'Contact no longer in this address book'
    )
    expect(wrapper.find('[aria-label="Delete"]').exists()).toBe(true)
  })

  it('navigates only to an end that is a contact of this book', async () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [
        rel({ id: 1, other: 'uid-1' }),
        rel({ id: 2, other: undefined, other_name: 'Zoe' }),
        rel({ id: 3, other: 'uid-gone' })
      ]
    })

    const clickable = wrapper.findAll('button.prm-rel-name')
    expect(clickable).toHaveLength(1)
    await clickable[0].trigger('click')
    expect(wrapper.emitted('navigate')?.[0]).toEqual(['uid-1'])

    // The plain name and the missing contact are text: a router push to a UID
    // this book does not hold lands on an empty detail view.
    expect(wrapper.find('.prm-rel-name--plain').text()).toBe('Zoe')
  })

  it('names the other end in the delete confirmation', async () => {
    const wrapper = mountWithGettext(PRMRelationships, {
      ...base,
      relationships: [rel({ other: 'uid-1' })]
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    await wrapper.find('[aria-label="Delete"]').trigger('click')
    expect(confirm.mock.calls[0][0]).toContain('Ana')
    expect(wrapper.emitted('remove')?.[0]).toEqual([1])
  })

  it('reads in Spanish when the app is in Spanish', () => {
    const wrapper = mountWithGettext(
      PRMRelationships,
      { ...base, relationships: [rel({ type: 'parent' })] },
      { language: 'es' }
    )

    expect(textsOf(wrapper, '.prm-rel-group-title')).toEqual(['Familia'])
    expect(textsOf(wrapper, '.prm-chip')).toEqual(['Padre o madre'])
  })
})
