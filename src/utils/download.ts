/**
 * Handing a generated file to the browser.
 *
 * `ContactsView` built a CSV and `ContactDetailView` built a vCard, each with
 * its own copy of the Blob, object URL, detached anchor and revoke dance. Only
 * one of them sanitised the file name, and that one is the one whose name
 * comes from user data.
 */

/**
 * Save `text` as a download named `filename`.
 *
 * The anchor is never added to the document: a click on a detached one still
 * starts the download, and appending it means remembering to remove it on
 * every path including the ones that throw.
 */
export function downloadText(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  // Safe directly after the click: the download is started while the event is
  // being dispatched, so the URL has already been read by the time this runs.
  URL.revokeObjectURL(url)
}

/**
 * A file name that survives the three big filesystems.
 *
 * Needed because contact names become file names: `AC/DC` as an organisation
 * is an ordinary card and a path separator, and a leading dot would make the
 * download invisible on a Unix desktop.
 */
export function safeFileName(name: string, fallback = 'contact'): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<>\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return cleaned || fallback
}

/** Today as `YYYY-MM-DD`, for the generated names of whole-book exports. */
export function todayStamp(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}
