// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { mountWithGettext, textsOf } from '../test-utils/mount'
import type {
  ContactSummary,
  PRMDebt,
  PRMGift,
  PRMLifeEvent,
  PRMPet,
  RelationshipGraph
} from '../types/prm'

/**
 * The panel is where the one release-breaking bug of this app happened: in #34
 * the panel was integrated under a tag that did not match the name it was
 * imported under, so Vue resolved nothing, the bundler dropped the import, and
 * no part of the panel reached `dist`. Every unit test passed.
 *
 * `component-resolution.spec.ts` catches that exact mistake by reading the
 * templates as text. These tests catch the family of mistakes around it, by
 * rendering: a tab whose body is empty, a lazy load that never fires or fires
 * on every switch, a badge reading the wrong source.
 *
 * The composable is replaced because it talks to the network. Everything below
 * the panel is real.
 */

const state = vi.hoisted(() => ({ prm: null as unknown as Record<string, unknown> }))
vi.mock('../composables/usePRM', () => ({ usePRM: () => state.prm }))

const PRMPanel = (await import('./PRMPanel.vue')).default
const { useCRM, resetCRMForTests } = await import('../composables/useCRM')
const { PRMRequestError } = await import('../utils/prm-client')

const gift = (over: Partial<PRMGift> = {}): PRMGift => ({
  id: 1,
  book: 'personal',
  contact: 'uid-me',
  name: 'A kite',
  status: 'idea',
  amount: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const debt = (over: Partial<PRMDebt> = {}): PRMDebt => ({
  id: 1,
  book: 'personal',
  contact: 'uid-me',
  direction: 'they_owe',
  amount: 1000,
  currency: 'EUR',
  status: 'outstanding',
  settled_at: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const pet = (over: Partial<PRMPet> = {}): PRMPet => ({
  id: 1,
  book: 'personal',
  contact: 'uid-me',
  name: 'Laika',
  species: 'dog',
  born: null,
  died: null,
  created_at: 1,
  updated_at: 1,
  ...over
})

const lifeEvent = (over: Partial<PRMLifeEvent> = {}): PRMLifeEvent => ({
  id: 1,
  book: 'personal',
  type: 'moved',
  date: { year: 2011, month: null, day: null },
  participants: [{ contact: 'uid-me' }],
  created_at: 1,
  updated_at: 1,
  ...over
})

/**
 * A stand-in for the composable with every collection empty and every call a
 * spy. The mutators are handed straight to the children as event handlers, so
 * they have to exist: Vue warns about an undefined handler and the click does
 * nothing, which is a passing test and a dead button.
 */
function fakePRM(over: Record<string, unknown> = {}) {
  const mutators = [
    'Note',
    'Date',
    'Reminder',
    'Activity',
    'Task',
    'Relationship',
    'Gift',
    'Debt',
    'Pet',
    'LifeEvent'
  ].flatMap((entity) => [`add${entity}`, `edit${entity}`, `remove${entity}`])

  const prm: Record<string, unknown> = {
    available: ref(true),
    loading: ref(false),
    error: ref(''),
    notes: ref([]),
    dates: ref([]),
    reminders: ref([]),
    activities: ref([]),
    tasks: ref([]),
    relationships: ref([]),
    relationshipTypes: ref([]),
    graph: ref<RelationshipGraph | null>(null),
    graphLoading: ref(false),
    gifts: ref([] as PRMGift[]),
    debts: ref([] as PRMDebt[]),
    debtBalances: ref([]),
    pets: ref([] as PRMPet[]),
    petSpecies: ref([]),
    belongingsLoading: ref(false),
    belongingsLoaded: ref(false),
    lifeEvents: ref([] as PRMLifeEvent[]),
    lifeEventTypes: ref([]),
    lifeEventsLoading: ref(false),
    lifeEventsLoaded: ref(false),
    summary: ref(null as ContactSummary | null),
    timeline: ref([]),
    timelineLoading: ref(false),
    hasMoreTimeline: () => false,
    load: vi.fn(),
    loadMoreTimeline: vi.fn(),
    ensureRelationshipTypes: vi.fn(),
    loadGraph: vi.fn(),
    ensurePetSpecies: vi.fn(),
    loadBelongings: vi.fn(),
    ensureLifeEventTypes: vi.fn(),
    loadLifeEvents: vi.fn(),
    dismissReminder: vi.fn(),
    toggleTask: vi.fn(),
    toggleDebt: vi.fn()
  }
  for (const name of mutators) prm[name] = vi.fn()
  return { ...prm, ...over }
}

const mountPanel = (props: Record<string, unknown> = {}) =>
  mountWithGettext(PRMPanel, { uid: 'uid-me', href: '/books/personal/me.vcf', ...props })

beforeEach(() => {
  localStorage.clear()
  resetCRMForTests()
  state.prm = fakePRM()
})

describe('PRMPanel', () => {
  it('renders nothing when the module is not there', () => {
    state.prm = fakePRM({ available: ref(false) })
    const wrapper = mountPanel()

    // The module ships disabled, so an app without it has to be a plain
    // address book rather than a broken box.
    expect(wrapper.find('.prm-panel').exists()).toBe(false)
  })

  it('still renders while it does not know yet', () => {
    // Undecided, which is what the panel sees before the first request
    // answers: it renders, because hiding and then appearing is worse.
    state.prm = fakePRM({ available: ref<boolean | null>(null) })

    expect(mountPanel().find('.prm-panel').exists()).toBe(true)
  })

  it('loads the contact on mount and again when the contact changes', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()

    expect(prm.load).toHaveBeenCalledWith('/books/personal/me.vcf', 'uid-me')

    // The detail view keeps the panel alive between contacts, so the state has
    // to follow the contact in view or it shows the previous person's notes.
    await wrapper.setProps({ uid: 'uid-other', href: '/books/personal/other.vcf' })
    expect(prm.load).toHaveBeenLastCalledWith('/books/personal/other.vcf', 'uid-other')
  })

  it('offers the six tabs', () => {
    expect(textsOf(mountPanel(), '.prm-tab')).toEqual([
      'Activity',
      'Dates and reminders',
      'Relationships',
      'Life events',
      'Pets',
      'Gifts and debts'
    ])
  })

  it('keeps the three facts above the tabs, whichever tab is open', async () => {
    const wrapper = mountPanel()
    expect(wrapper.findAll('.prm-fact')).toHaveLength(3)
    await wrapper.findAll('.prm-tab')[3].trigger('click')
    expect(wrapper.findAll('.prm-fact')).toHaveLength(3)
  })

  it('renders a body for every tab', async () => {
    const wrapper = mountPanel()

    // This is the #34 class of bug: a tab that selects, highlights, and shows
    // an empty panel because its component never resolved.
    const expected: Array<[string, string]> = [
      ['Activity', '.prm-composer'],
      ['Dates and reminders', '.prm-dates'],
      ['Relationships', '.prm-relationships'],
      ['Life events', '.prm-events'],
      ['Pets', '.prm-pets'],
      ['Gifts and debts', '.prm-gifts']
    ]

    for (const [label, selector] of expected) {
      const tab = wrapper.findAll('.prm-tab').find((t) => t.text().startsWith(label))
      await tab?.trigger('click')
      expect(wrapper.find(selector).exists(), `${label} renders ${selector}`).toBe(true)
      expect(wrapper.find('.prm-panel-body').text().length).toBeGreaterThan(0)
    }

    // The tabs that carry a second section render both.
    expect(wrapper.find('.prm-debts').exists()).toBe(true)
    await wrapper.findAll('.prm-tab')[1].trigger('click')
    expect(wrapper.find('.prm-reminders').exists()).toBe(true)
  })

  it('shows the whole stream under the composer, and each list behind its filter', async () => {
    const wrapper = mountPanel()

    expect(wrapper.find('.prm-timeline').exists()).toBe(true)
    const expected: Array<[string, string]> = [
      ['Interactions', '.prm-activities'],
      ['Notes', '.prm-notes'],
      ['Tasks', '.prm-tasks'],
      ['Everything', '.prm-timeline']
    ]
    for (const [label, selector] of expected) {
      const button = wrapper.findAll('.prm-filter').find((b) => b.text().startsWith(label))
      await button?.trigger('click')
      expect(wrapper.find(selector).exists(), `${label} renders ${selector}`).toBe(true)
      expect(button?.attributes('aria-pressed')).toBe('true')
    }
  })

  it('hands what the composer writes to the matching mutator', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()

    await wrapper.find('.prm-composer-text').setValue('Coffee in Malasaña')
    await wrapper.find('form.prm-composer').trigger('submit')
    expect(prm.addActivity).toHaveBeenCalledOnce()
    expect((prm.addActivity as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      summary: 'Coffee in Malasaña'
    })

    const note = wrapper.findAll('.prm-composer-kind').find((b) => b.text() === 'Note')
    await note?.trigger('click')
    await wrapper.find('.prm-composer-text').setValue('Allergic to nuts')
    await wrapper.find('form.prm-composer').trigger('submit')
    expect(prm.addNote).toHaveBeenCalledWith({ body: 'Allergic to nuts' })
  })

  it('marks the open tab for the reader and for a screen reader', async () => {
    const wrapper = mountPanel()

    const tabs = wrapper.findAll('.prm-tab')
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    await tabs[2].trigger('click')
    expect(wrapper.findAll('.prm-tab')[2].classes()).toContain('prm-tab--active')
    expect(wrapper.findAll('.prm-tab')[0].attributes('aria-selected')).toBe('false')
  })

  it('fetches the belongings when the gifts tab is first opened, and not again', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()

    // Nothing is fetched with the contact: that would be four more requests
    // for a tab most visits never reach.
    expect(prm.loadBelongings).not.toHaveBeenCalled()

    await wrapper.findAll('.prm-tab')[5].trigger('click')
    expect(prm.loadBelongings).toHaveBeenCalledOnce()
    // The species catalogue is only for the pets form.
    expect(prm.ensurePetSpecies).not.toHaveBeenCalled()

    // Every mutation reloads the lists already, so refetching on each switch
    // would be four requests for data that is on screen.
    ;(prm.belongingsLoaded as { value: boolean }).value = true
    await wrapper.findAll('.prm-tab')[0].trigger('click')
    await wrapper.findAll('.prm-tab')[4].trigger('click')
    expect(prm.loadBelongings).toHaveBeenCalledOnce()
    expect(prm.ensurePetSpecies).toHaveBeenCalledOnce()
  })

  it('fetches the relationship catalogue and the graph the same way', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()

    expect(prm.loadGraph).not.toHaveBeenCalled()
    await wrapper.findAll('.prm-tab')[2].trigger('click')
    expect(prm.ensureRelationshipTypes).toHaveBeenCalledOnce()
    expect(prm.loadGraph).toHaveBeenCalledOnce()
  })

  it('fetches what the open tab shows again when the contact changes', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()
    await wrapper.findAll('.prm-tab')[2].trigger('click')

    await wrapper.setProps({ uid: 'uid-other' })

    expect(prm.loadGraph).toHaveBeenCalledTimes(2)
  })

  it('fetches the life events when their tab is first opened, and not again', async () => {
    const prm = fakePRM()
    state.prm = prm
    const wrapper = mountPanel()

    expect(prm.loadLifeEvents).not.toHaveBeenCalled()

    await wrapper.findAll('.prm-tab')[3].trigger('click')
    expect(prm.loadLifeEvents).toHaveBeenCalledOnce()
    expect(prm.ensureLifeEventTypes).toHaveBeenCalledOnce()

    ;(prm.lifeEventsLoaded as { value: boolean }).value = true
    await wrapper.findAll('.prm-tab')[0].trigger('click')
    await wrapper.findAll('.prm-tab')[3].trigger('click')
    expect(prm.loadLifeEvents).toHaveBeenCalledOnce()
  })

  it('counts the life events from the summary before the list is loaded', () => {
    state.prm = fakePRM({
      summary: ref({ life_events: 4 } as ContactSummary),
      // Rows that belong to nobody yet: the list is empty until the tab is
      // opened, and reading it would show 0 next to a contact with four.
      lifeEvents: ref([])
    })

    expect(mountPanel().findAll('.prm-tab')[3].text()).toContain('4')
  })

  it('counts them from the list once it is loaded', () => {
    state.prm = fakePRM({
      summary: ref({ life_events: 9 } as ContactSummary),
      lifeEventsLoaded: ref(true),
      lifeEvents: ref([lifeEvent(), lifeEvent({ id: 2 })])
    })
    const wrapper = mountPanel()

    // Recording an event has to move the badge without a second summary
    // request.
    expect(wrapper.findAll('.prm-tab')[3].text()).toContain('2')
    expect(wrapper.findAll('.prm-tab')[3].text()).not.toContain('9')
  })

  it('counts pending gifts and debts, and pets, from the summary before the lists are loaded', () => {
    state.prm = fakePRM({
      summary: ref({ gift_ideas: 2, open_debts: 1, pets: 1 } as ContactSummary),
      // Plenty of rows in the lists, which must be ignored while they belong
      // to nobody: the summary is what arrived with this contact.
      gifts: ref([gift(), gift({ id: 2 }), gift({ id: 3 })])
    })
    const tabs = mountPanel().findAll('.prm-tab')

    expect(tabs[5].text()).toContain('3')
    expect(tabs[4].text()).toContain('1')
  })

  it('counts them from the lists once they are loaded', () => {
    const prm = fakePRM({
      summary: ref({ gift_ideas: 9, open_debts: 9, pets: 9 } as ContactSummary),
      belongingsLoaded: ref(true),
      gifts: ref([gift(), gift({ id: 2, status: 'given' })]),
      debts: ref([debt(), debt({ id: 2, status: 'settled', settled_at: 2 })]),
      pets: ref([pet(), pet({ id: 2 })])
    })
    state.prm = prm
    const tabs = mountPanel().findAll('.prm-tab')

    // Adding a gift has to move the badge without a second summary request,
    // and a gift given or a debt settled is history, not a pending matter.
    expect(tabs[5].text()).toContain('2')
    expect(tabs[5].text()).not.toContain('9')
    expect(tabs[4].text()).toContain('2')
  })

  it('shows no badge when there is nothing pending', () => {
    state.prm = fakePRM({
      summary: ref({ gift_ideas: 0, open_debts: 0, pets: 0 } as ContactSummary)
    })

    expect(mountPanel().findAll('.prm-tab')[5].find('.prm-tab-count').exists()).toBe(false)
  })

  it('counts open tasks only', () => {
    state.prm = fakePRM({
      tasks: ref([
        { id: 1, title: 'a', completed_at: null },
        { id: 2, title: 'b', completed_at: 1700000000 }
      ])
    })

    const wrapper = mountPanel()
    const tasks = wrapper.findAll('.prm-filter').find((b) => b.text().startsWith('Tasks'))
    expect(tasks?.find('.prm-filter-count').text()).toBe('1')
    expect(textsOf(wrapper, '.prm-fact dd')).toContain('1')
  })

  it('hides the tabs the user switched off, and falls back when the open one goes', async () => {
    const crm = useCRM()
    const wrapper = mountPanel()
    await wrapper.findAll('.prm-tab')[4].trigger('click')

    crm.setModule('pets', false)
    crm.setModule('belongings', false)
    await nextTick()

    expect(textsOf(wrapper, '.prm-tab')).toEqual([
      'Activity',
      'Dates and reminders',
      'Relationships',
      'Life events'
    ])
    expect(wrapper.find('.prm-composer').exists()).toBe(true)
  })

  it('renders nothing when the user switched the CRM off, whatever the server says', () => {
    useCRM().setUserEnabled(false)
    expect(mountPanel().find('.prm-panel').exists()).toBe(false)
  })

  it('says plainly when there is no interaction and no reminder', () => {
    const facts = textsOf(mountPanel(), '.prm-fact')

    // An empty string next to "Last interaction" reads as a loading bug.
    expect(facts[0]).toContain('never')
    expect(facts[1]).toContain('none')
  })

  it('offers a retry that loads again when something failed', async () => {
    // The error as thrown, not a sentence: #95 moved the wording to the view,
    // so what the panel stores is the rejection itself.
    const prm = fakePRM({ error: ref(new PRMRequestError(500)) })
    state.prm = prm
    const wrapper = mountPanel()

    const alert = wrapper.find('[role="alert"]')
    expect(alert.text()).toContain('The server failed to answer')
    await alert.find('button').trigger('click')
    expect(prm.load).toHaveBeenCalledTimes(2)
  })

  it('passes a click on a related contact up to the view that owns the routing', async () => {
    state.prm = fakePRM({
      relationships: ref([
        {
          id: 1,
          book: 'personal',
          contact: 'uid-me',
          other: 'uid-1',
          type: 'sibling',
          group: 'family',
          reverse: false,
          created_at: 1,
          updated_at: 1
        }
      ])
    })
    const wrapper = mountPanel({ contacts: [{ uid: 'uid-1', displayName: 'Ana' }] })

    await wrapper.findAll('.prm-tab')[2].trigger('click')
    await wrapper.find('button.prm-rel-name').trigger('click')

    expect(wrapper.emitted('navigate')?.[0]).toEqual(['uid-1'])
  })

  it('hands the contacts of the book down so UIDs become names', async () => {
    state.prm = fakePRM({
      relationships: ref([
        {
          id: 1,
          book: 'personal',
          contact: 'uid-me',
          other: 'uid-1',
          type: 'sibling',
          group: 'family',
          reverse: false,
          created_at: 1,
          updated_at: 1
        }
      ])
    })
    const wrapper = mountPanel({ contacts: [{ uid: 'uid-1', displayName: 'Ana' }] })

    await wrapper.findAll('.prm-tab')[2].trigger('click')
    // The module stores no names of its own: identity stays in CardDAV, so a
    // panel that was not given the book shows UIDs.
    expect(wrapper.find('.prm-rel-name').text()).toBe('Ana')
  })

  it('reads in Spanish when the app is in Spanish', () => {
    const wrapper = mountWithGettext(
      PRMPanel,
      { uid: 'uid-me', href: '/books/personal/me.vcf' },
      { language: 'es' }
    )

    expect(textsOf(wrapper, '.prm-tab')).toEqual([
      'Actividad',
      'Fechas y recordatorios',
      'Relaciones',
      'Eventos vitales',
      'Mascotas',
      'Regalos y deudas'
    ])
  })

  it('exposes the tabs as a WAI-ARIA tabs pattern', () => {
    const wrapper = mountPanel()

    for (const tab of wrapper.findAll('.prm-tab')) {
      expect(tab.attributes('role')).toBe('tab')
      expect(tab.attributes('id')).toMatch(/^prm-tab-/)
      expect(tab.attributes('aria-controls')).toBe('prm-panel')
    }

    const panel = wrapper.find('.prm-panel-body')
    expect(panel.attributes('role')).toBe('tabpanel')
    expect(panel.attributes('id')).toBe('prm-panel')
    expect(panel.attributes('aria-labelledby')).toBe('prm-tab-activity')
  })

  it('keeps focus on the active tab only', async () => {
    const wrapper = mountPanel()
    const tabs = () => wrapper.findAll('.prm-tab')

    expect(tabs()[0].attributes('tabindex')).toBe('0')
    for (const tab of tabs().slice(1)) {
      expect(tab.attributes('tabindex')).toBe('-1')
    }

    await tabs()[2].trigger('click')
    expect(tabs()[2].attributes('tabindex')).toBe('0')
    expect(tabs()[0].attributes('tabindex')).toBe('-1')
  })

  it('moves selection and focus with the arrow keys, wrapping at the ends', async () => {
    const wrapper = mountPanel()
    const tabs = () => wrapper.findAll('.prm-tab')

    // Derived, not hard-coded: the panel grows a tab every time the PRM module
    // grows a section, and a test that counted them had to be edited for a
    // change that has nothing to do with the keyboard.
    const last = tabs().length - 1
    expect(last).toBeGreaterThan(1) // wrapping is only meaningful with 3 or more
    const lastId = tabs()[last].attributes('id')

    // Left from the first tab wraps around to the last.
    await tabs()[0].trigger('keydown', { key: 'ArrowLeft' })
    expect(tabs()[last].attributes('aria-selected')).toBe('true')
    expect(document.activeElement?.id).toBe(lastId)

    // Right from the last tab wraps around to the first.
    await tabs()[last].trigger('keydown', { key: 'ArrowRight' })
    expect(tabs()[0].attributes('aria-selected')).toBe('true')

    // Right walks forward one tab.
    await tabs()[0].trigger('keydown', { key: 'ArrowRight' })
    expect(tabs()[1].attributes('aria-selected')).toBe('true')

    // Home and End jump to the ends.
    await tabs()[0].trigger('keydown', { key: 'End' })
    expect(tabs()[last].attributes('aria-selected')).toBe('true')
    await tabs()[0].trigger('keydown', { key: 'Home' })
    expect(tabs()[0].attributes('aria-selected')).toBe('true')
  })
})

// ---------------------------------------------------------------------------
// Issue #93: a life event can be shared, so deleting it from here removes it
// from the other participants too, and the panel says how many. That sentence
// was a single `$gettext` with the count written into it, which made "removed
// from 1 other contacts as well" the message for the commonest case of all: an
// event shared with one person.
// ---------------------------------------------------------------------------

describe('PRMPanel - the notice after deleting a shared life event', () => {
  async function removeSharedWith(people: number, language: 'en' | 'es' = 'en') {
    const prm = fakePRM({
      lifeEventsLoaded: ref(true),
      lifeEvents: ref([
        {
          id: 3,
          book: 'personal',
          type: 'moved',
          title: 'The wedding',
          description: '',
          place: '',
          date: { year: 2020, month: null, day: null },
          participants: [{ contact: 'uid-me' }],
          created_at: 1,
          updated_at: 1
        } as PRMLifeEvent
      ])
    })
    // What the composable answers with: everyone the event was on, the contact
    // being looked at included, which the panel filters out of the count.
    prm.removeLifeEvent = vi
      .fn()
      .mockResolvedValue([
        { contact: 'uid-me' },
        ...Array.from({ length: people }, (_, i) => ({ contact: `uid-${i}` }))
      ])
    state.prm = prm

    const wrapper = mountWithGettext(
      PRMPanel,
      { uid: 'uid-me', href: '/books/personal/me.vcf' },
      { language }
    )
    await wrapper.findAll('.prm-tab')[3].trigger('click')
    // By its icon rather than its `aria-label`: the label is translated, so
    // `[aria-label="Delete"]` finds nothing once the panel is in Spanish, which
    // is half of what these tests are for.
    const deleteButton = wrapper
      .findAll('.prm-event button')
      .find((b) => b.html().includes('delete-bin'))!
    await deleteButton.trigger('click')
    await wrapper.find('.confirm-dialog .oc-modal-body-actions-confirm').trigger('click')
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    return wrapper.find('.prm-event-notice').text().replace(/\s+/g, ' ')
  }

  it('says one other contact, not "1 other contacts"', async () => {
    expect(await removeSharedWith(1)).toBe('The event was removed from 1 other contact as well.')
    expect(await removeSharedWith(1, 'es')).toBe('El evento se quitó también de 1 contacto más.')
  })

  it('still says contacts for more than one', async () => {
    expect(await removeSharedWith(3)).toBe('The event was removed from 3 other contacts as well.')
    expect(await removeSharedWith(3, 'es')).toBe('El evento se quitó también de 3 contactos más.')
  })

  it('says nothing about others when nobody else was on it', async () => {
    expect(await removeSharedWith(0)).toBe('The event was removed.')
  })
})
