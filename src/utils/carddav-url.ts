/**
 * URL of a contact resource inside an address book. The name is
 * percent-encoded so it always stays one path segment of the book: a UID
 * from an imported file may hold '/', '?' or '#'.
 */
export function contactHref(bookUrl: string, uid: string): string {
  return `${bookUrl.replace(/\/$/, '')}/${encodeURIComponent(uid)}.vcf`
}

/**
 * Whether a resolved CardDAV path may receive the Basic app token: under
 * /carddav/ and without encoded dot segments or slashes, which the URL parser
 * leaves alone but a proxy may decode ("/carddav/%2e%2e/auth-app/tokens").
 */
export function isSafeCardDAVPath(pathname: string): boolean {
  return pathname.startsWith('/carddav/') && !/%2e|%2f|%5c/i.test(pathname)
}
