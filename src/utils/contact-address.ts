import type { ContactAddress } from '../types/contact'

/**
 * The seven ADR components of RFC 6350 §6.3.1, in the order they appear in the
 * property, as the keys this app models them with.
 *
 * Written once and read by everything that has to ask "what is in this
 * address". The editor used to decide what to keep with five of them inline,
 * leaving out the post office box and the unit, so saving a contact deleted
 * any address that only had those - addresses the editor does not even show
 * (#218).
 */
const COMPONENTS = [
  'poBox',
  'extended',
  'street',
  'city',
  'region',
  'postalCode',
  'country'
] as const

/**
 * Whether the address says where anything is.
 *
 * A `type` or a `pref` on their own do not make an address: `ADR;TYPE=HOME:;;;;;;`
 * is an empty property and dropping it is right. A post office box or a flat
 * number on their own do, and both are what somebody typed into another client.
 */
export function addressHasContent(addr: ContactAddress): boolean {
  return COMPONENTS.some((key) => addr[key]?.trim())
}

/**
 * The address on one line, for a list or a detail row.
 *
 * Street before unit rather than the RFC's order, because "Calle Mayor 1,
 * 3º B" is how it is read out and how every other client prints it. The region
 * is skipped when it repeats the city, which `city=Madrid, region=Madrid`
 * cards make common enough to be worth not printing twice.
 */
export function formatAddress(addr: ContactAddress): string {
  const city = [addr.postalCode, addr.city]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(' ')
  const region = addr.region?.trim()
  const sameAsCity = region && addr.city?.trim().toLowerCase() === region.toLowerCase()
  return [
    addr.poBox?.trim(),
    addr.street?.trim(),
    addr.extended?.trim(),
    city,
    sameAsCity ? '' : region,
    addr.country?.trim()
  ]
    .filter(Boolean)
    .join(', ')
}
