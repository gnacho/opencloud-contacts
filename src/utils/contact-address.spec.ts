import { describe, expect, it } from 'vitest'

import { addressHasContent, formatAddress } from './contact-address'

describe('addressHasContent', () => {
  it('counts a post office box and a unit as an address', () => {
    // The editor used to keep an address only if it had a street, a city, a
    // postal code, a country or a region, so a card written elsewhere with a
    // PO box or a flat number lost it on the next save (#218).
    expect(addressHasContent({ poBox: 'Apartado 42' })).toBe(true)
    expect(addressHasContent({ extended: 'Piso 3 puerta B' })).toBe(true)
  })

  it('counts every other component too', () => {
    expect(addressHasContent({ street: 'Calle Mayor 1' })).toBe(true)
    expect(addressHasContent({ city: 'Madrid' })).toBe(true)
    expect(addressHasContent({ region: 'Jalisco' })).toBe(true)
    expect(addressHasContent({ postalCode: '28001' })).toBe(true)
    expect(addressHasContent({ country: 'ES' })).toBe(true)
  })

  it('does not count a type, a preference or whitespace', () => {
    // `ADR;TYPE=HOME:;;;;;;` is an empty property some other client wrote.
    expect(addressHasContent({})).toBe(false)
    expect(addressHasContent({ type: 'HOME', pref: true })).toBe(false)
    expect(addressHasContent({ street: '   ' })).toBe(false)
    expect(addressHasContent({ type: 'WORK', extraParams: ['LABEL=x'] })).toBe(false)
  })
})

describe('formatAddress', () => {
  it('prints the components the detail view used to leave out', () => {
    expect(formatAddress({ poBox: 'Apartado 42' })).toBe('Apartado 42')
    expect(formatAddress({ extended: 'Piso 3 puerta B' })).toBe('Piso 3 puerta B')
    expect(formatAddress({ street: 'Calle Mayor 1', region: 'Jalisco' })).toBe(
      'Calle Mayor 1, Jalisco'
    )
  })

  it('reads street before unit, as it is said out loud', () => {
    expect(
      formatAddress({
        street: 'Calle Mayor 1',
        extended: '3º B',
        postalCode: '28001',
        city: 'Madrid',
        country: 'ES'
      })
    ).toBe('Calle Mayor 1, 3º B, 28001 Madrid, ES')
  })

  it('does not print the region twice when it repeats the city', () => {
    // `city=Madrid, region=Madrid` is what a Spanish card looks like.
    expect(
      formatAddress({ street: 'Calle Mayor 1', city: 'Madrid', region: 'madrid', country: 'ES' })
    ).toBe('Calle Mayor 1, Madrid, ES')
  })

  it('is empty for an address with nothing in it', () => {
    expect(formatAddress({ type: 'HOME' })).toBe('')
  })
})
