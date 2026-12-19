/**
 * How an address book is named on screen.
 *
 * There are two candidate names and they are not equivalent. The display name
 * is a DAV property (RFC 4918 15.2) and it is the one the user chose: a rename
 * is a PROPPATCH of displayname, and the collection path stays where it is.
 * The last path segment is a server-side identifier that nobody picked, and on
 * a fresh account it reads `def-addressbook`.
 *
 * So the display name wins when there is one, and the path segment is only the
 * fallback for a collection that has no displayname set at all.
 *
 * Kept as a pure function of (path, names) so every view that lists books
 * names them the same way, and so the rule is testable without a DOM.
 */
export function bookLabel(path: string, names: Record<string, string>): string {
  const name = names[path]
  if (name) return name
  return labelFromPath(path)
}

/**
 * The fallback half on its own, because discovery needs it too: a book with no
 * displayname still has to reach the picker with a label, and deriving it in a
 * second place would be a second rule that drifts from this one.
 */
export function labelFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  const segment = parts[parts.length - 1]
  if (!segment) return path

  // Path segments are percent-encoded, so a book called "Trabajo y más"
  // arrives as "Trabajo%20y%20m%C3%A1s". A segment that is not valid encoding
  // is shown as it came rather than throwing in the middle of a render.
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}
