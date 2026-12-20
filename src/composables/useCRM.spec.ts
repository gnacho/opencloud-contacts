// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  CRM_MODULES_KEY,
  CRM_PREFERENCE_KEY,
  reportCRMAvailability,
  resetCRMForTests,
  useCRM
} from './useCRM'

beforeEach(() => {
  localStorage.clear()
  resetCRMForTests()
})

describe('useCRM', () => {
  it('is unknown until something has asked the module, and off-limits to the navigation', () => {
    const crm = useCRM()
    expect(crm.available.value).toBeNull()
    expect(crm.enabled.value).toBe(false)
    // The contact panel keeps its old behaviour: it renders while unknown.
    expect(crm.maybeEnabled.value).toBe(true)
  })

  it('turns on when the module answers and off when it is not there', () => {
    const crm = useCRM()
    reportCRMAvailability(true)
    expect(crm.enabled.value).toBe(true)
    reportCRMAvailability(false)
    expect(crm.enabled.value).toBe(false)
    expect(crm.maybeEnabled.value).toBe(false)
  })

  it('lets the user switch it off on a server that has it, and remembers that', () => {
    const crm = useCRM()
    reportCRMAvailability(true)
    crm.setUserEnabled(false)

    expect(crm.enabled.value).toBe(false)
    expect(localStorage.getItem(CRM_PREFERENCE_KEY)).toBe('false')

    resetCRMForTests()
    reportCRMAvailability(true)
    expect(useCRM().enabled.value).toBe(false)
  })

  it('keeps the sections a user hid, and ignores a value it cannot read', () => {
    const crm = useCRM()
    crm.setModule('pets', false)
    expect(JSON.parse(localStorage.getItem(CRM_MODULES_KEY) ?? '{}')).toMatchObject({ pets: false })

    localStorage.setItem(CRM_MODULES_KEY, '{not json')
    resetCRMForTests()
    expect(useCRM().modules.value.pets).toBe(true)
  })

  it('only accepts the silences the settings offer', () => {
    const crm = useCRM()
    crm.setStaleDays(60)
    expect(crm.staleDays.value).toBe(60)
    crm.setStaleDays(7)
    expect(crm.staleDays.value).toBe(60)
  })
})
