/**
 * URL of a contact resource inside an address book. The name is
 * percent-encoded so it always stays one path segment of the book: a UID
 * from an imported file may hold '/', '?' or '#'. Slashes are replaced, since
 * servers and `isSafeCardDAVPath` refuse an encoded one.
 */
export function contactHref(bookUrl: string, uid: string): string {
  return `${bookUrl.replace(/\/$/, '')}/${encodeURIComponent(uid.replace(/[/\\]/g, '_'))}.vcf`
}

/**
 * Whether a resolved CardDAV path may receive the Basic app token: under
 * /carddav/ and without encoded dot segments or slashes, which the URL parser
 * leaves alone but a proxy may decode ("/carddav/%2e%2e/auth-app/tokens").
 */
export function isSafeCardDAVPath(pathname: string): boolean {
  return pathname.startsWith('/carddav/') && !/%2e|%2f|%5c/i.test(pathname)
}

/**
 * The collection a contact resource lives in: its href minus the resource
 * name. Both inputs and outputs are full or path-shaped URLs with a trailing
 * slash, so a contact href can be matched against an address book href
 * directly.
 */
export function collectionHrefOf(href: string): string {
  const cut = href.lastIndexOf('/')
  if (cut === -1) return href
  return href.slice(0, cut + 1)
}

/**
 * Whether `targetPath` is a child collection of `homePath` (the user's own
 * addressbook home), and not the home itself. Used to refuse a destructive
 * method (DELETE) on the home collection or on a collection outside the
 * user's scope, such as a book shared by another account. Paths are compared
 * as pathnames with a trailing slash, so a sibling prefix ("/carddav/u/")
 * never matches ("/carddav/u/../" is normalized away by the URL parser before
 * this is called).
 */
export function isChildCollectionPath(targetPath: string, homePath: string): boolean {
  const home = homePath.endsWith('/') ? homePath : `${homePath}/`
  const target = targetPath.endsWith('/') ? targetPath : `${targetPath}/`
  return target !== home && target.startsWith(home)
}
