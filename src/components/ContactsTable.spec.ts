// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import { mountWithGettext } from '../test-utils/mount'
import ContactsTable from './ContactsTable.vue'
import type { Contact } from '../types/contact'

/**
 * The table half of the list, pulled out of a 1533-line `ContactsView`.
 *
 * Mounted for real rather than asserted as text: a sortable header is a click
 * target with an `aria-sort` the screen reader reads out, and a checkbox whose
 * third state is set by a property that no template can express.
 */

const contact = (over: Partial<Contact> = {}): Contact =>
  ({
    uid: over.displayName ?? 'u',
    displayName: 'Ada Lovelace',
    emails: [],
    phones: [],
    addresses: [],
    raw: '',
    ...over
  }) as Contact

const ada = contact({
  displayName: 'Ada Lovelace',
  organization: 'Analytical Engines',
  categories: ['Pioneers', 'Friends'],
  emails: [{ value: 'ada@engines.test', type: 'work' }],
  phones: [{ value: '+34600123456', type: 'cell' }]
} as Partial<Contact>)

const bare = contact({ displayName: 'Nobody' })

function mountTable(over: Record<string, unknown> = {}): VueWrapper {
  return mountWithGettext(ContactsTable, {
    contacts: [ada],
    selected: new Set<string>(),
    sortKey: 'displayName',
    sortAsc: true,
    ...over
  })
}

/** The header cells, minus the checkbox column and the avatar spacer. */
const headers = (w: VueWrapper) => w.findAll('th').slice(2)

describe('ContactsTable - what it shows', () => {
  it('puts the contact in a row with its name as a real button', () => {
    const wrapper = mountTable()

    // A button rather than a clickable cell, so the keyboard gets one tab stop
    // per row whose accessible name is the contact's name.
    const name = wrapper.find('.contact-row button.contact-name')
    expect(name.text()).toBe('Ada Lovelace')
  })

  it('links the email and the phone so a click can start a mail or a call', () => {
    const wrapper = mountTable()

    expect(wrapper.find('.col-email a').attributes('href')).toBe('mailto:ada@engines.test')
    expect(wrapper.find('.col-phone a').attributes('href')).toBe('tel:+34600123456')
  })

  it('shows the group chips of a contact that has them', () => {
    expect(
      mountTable()
        .findAll('.contact-category-chip')
        .map((c) => c.text())
    ).toEqual(['Pioneers', 'Friends'])
  })

  it('marks an absent value instead of leaving the cell blank', () => {
    // A blank cell reads as a rendering failure; a dash says the card has no
    // organisation.
    const wrapper = mountTable({ contacts: [bare] })
    const dashes = wrapper.findAll('.text-muted').map((d) => d.text())

    expect(dashes).toEqual(['–', '–', '–'])
  })

  it('labels the table for a screen reader without a visible heading', () => {
    // The page title already says "Contacts"; a caption repeats it for anyone
    // who lands on the table itself.
    const caption = mountTable().find('caption')
    expect(caption.text()).toBe('Contacts')
    expect(caption.classes()).toContain('sr-only')
  })
})

describe('ContactsTable - sorting', () => {
  it('announces which column is sorted, and in which direction', () => {
    const asc = headers(mountTable()).map((h) => h.attributes('aria-sort'))
    expect(asc).toEqual(['ascending', 'none', 'none', 'none', 'none'])

    const desc = headers(mountTable({ sortAsc: false })).map((h) => h.attributes('aria-sort'))
    expect(desc[0]).toBe('descending')
  })

  it('says none on a column that is not the sorted one', () => {
    const byEmail = headers(mountTable({ sortKey: 'email' })).map((h) => h.attributes('aria-sort'))
    // Name, groups, organisation, email, phone.
    expect(byEmail).toEqual(['none', 'none', 'none', 'ascending', 'none'])
  })

  it('reports a click on a header instead of sorting behind the parent back', async () => {
    // The parent owns the order because a shift-click range and the CSV export
    // both follow the visible order, so there can only be one sorted list.
    const wrapper = mountTable()
    await headers(wrapper)[2].trigger('click')

    expect(wrapper.emitted('sort')).toEqual([['organization']])
  })

  it('ignores a click on the column that cannot be sorted', async () => {
    // Groups is a list per contact; sorting by it would have to pick one, and
    // which one is arbitrary.
    const wrapper = mountTable()
    const groupsHeader = headers(wrapper)[1]

    expect(groupsHeader.classes()).not.toContain('col-sortable')
    await groupsHeader.trigger('click')
    expect(wrapper.emitted('sort')).toBeUndefined()
  })
})

describe('ContactsTable - selection', () => {
  it('ticks the rows the parent says are selected', () => {
    const wrapper = mountTable({
      contacts: [ada, bare],
      selected: new Set(['Ada Lovelace'])
    })
    const boxes = wrapper.findAll('.contact-row input[type="checkbox"]')

    expect(boxes.map((b) => (b.element as HTMLInputElement).checked)).toEqual([true, false])
  })

  it('names the contact in the label of its checkbox', () => {
    // "Select" on its own, repeated down a column, tells a screen reader user
    // nothing about what is being selected.
    expect(mountTable().find('.contact-row input').attributes('aria-label')).toBe(
      'Select Ada Lovelace'
    )
  })

  it('passes the click event up, because a shift-click selects a range', async () => {
    const wrapper = mountTable()
    await wrapper.find('.contact-row input').trigger('click', { shiftKey: true })

    const [[uid, event]] = wrapper.emitted('toggle-select') as [string, MouseEvent][]
    expect(uid).toBe('Ada Lovelace')
    expect(event.shiftKey).toBe(true)
  })

  it('does not open the contact when the checkbox is clicked', async () => {
    // The row opens the contact on click, so without a stopped propagation
    // every attempt to select one navigates away from the list instead.
    const wrapper = mountTable()
    await wrapper.find('.contact-row input').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
  })

  it('does not open the contact when an email link is clicked', async () => {
    const wrapper = mountTable()
    await wrapper.find('.col-email a').trigger('click')

    expect(wrapper.emitted('open')).toBeUndefined()
  })

  it('opens the contact on a click anywhere else in the row', async () => {
    const wrapper = mountTable()
    await wrapper.find('.contact-row').trigger('click')

    expect(wrapper.emitted('open')).toEqual([[ada]])
  })

  // ---------------------------------------------------------------
  // The header checkbox, whose third state cannot be set from a template
  // ---------------------------------------------------------------

  it('is unticked and plain when nothing is selected', () => {
    const box = mountTable().find('.select-all-checkbox').element as HTMLInputElement

    expect(box.checked).toBe(false)
    expect(box.indeterminate).toBe(false)
  })

  it('goes indeterminate when some but not all rows are selected', () => {
    const wrapper = mountTable({
      contacts: [ada, bare],
      selected: new Set(['Ada Lovelace'])
    })
    const box = wrapper.find('.select-all-checkbox').element as HTMLInputElement

    expect(box.checked).toBe(false)
    expect(box.indeterminate).toBe(true)
  })

  it('is ticked when every row is selected', () => {
    const wrapper = mountTable({
      contacts: [ada, bare],
      selected: new Set(['Ada Lovelace', 'Nobody'])
    })
    const box = wrapper.find('.select-all-checkbox').element as HTMLInputElement

    expect(box.checked).toBe(true)
    expect(box.indeterminate).toBe(false)
  })

  it('counts only the rows it is showing, not the whole book', () => {
    // The parent hands it the filtered list, so a search that hides the one
    // unselected contact has to leave the header ticked rather than mixed.
    const wrapper = mountTable({ contacts: [ada], selected: new Set(['Ada Lovelace', 'Nobody']) })
    const box = wrapper.find('.select-all-checkbox').element as HTMLInputElement

    expect(box.checked).toBe(true)
  })

  it('is not ticked on an empty table', () => {
    // `every` on an empty array is true, which would tick the box over no rows.
    const box = mountTable({ contacts: [] }).find('.select-all-checkbox')
      .element as HTMLInputElement

    expect(box.checked).toBe(false)
  })

  it('asks the parent to toggle them all', async () => {
    const wrapper = mountTable()
    await wrapper.find('.select-all-checkbox').trigger('change')

    expect(wrapper.emitted('toggle-select-all')).toHaveLength(1)
  })
})
