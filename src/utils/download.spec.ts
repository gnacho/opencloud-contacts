// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { downloadText, safeFileName, todayStamp } from './download'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('handing a generated file to the browser', () => {
  function spyOnDownload() {
    const created: Blob[] = []
    const revoked: string[] = []
    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => {
        created.push(blob)
        return 'blob:test'
      },
      revokeObjectURL: (url: string) => revoked.push(url)
    })
    const click = vi.fn()
    const anchor = { href: '', download: '', click } as unknown as HTMLAnchorElement
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(anchor)
    return { created, revoked, click, anchor, createElement }
  }

  it('names the file and clicks an anchor that was never added to the page', () => {
    const { click, anchor, createElement } = spyOnDownload()

    downloadText('contacts-2026-06-20.csv', 'text/csv;charset=utf-8', 'a,b\n1,2')

    expect(createElement).toHaveBeenCalledWith('a')
    expect(anchor.download).toBe('contacts-2026-06-20.csv')
    expect(anchor.href).toBe('blob:test')
    expect(click).toHaveBeenCalledOnce()
    // Appending it would mean remembering to remove it on every path,
    // including the ones that throw.
    expect(document.querySelector('a')).toBeNull()
  })

  it('releases the object URL instead of leaking one per export', () => {
    const { revoked } = spyOnDownload()

    downloadText('x.vcf', 'text/vcard;charset=utf-8', 'BEGIN:VCARD')

    expect(revoked).toEqual(['blob:test'])
  })

  it('keeps the content and the type it was given', async () => {
    const { created } = spyOnDownload()

    downloadText('x.csv', 'text/csv;charset=utf-8', '\uFEFFa,b')

    expect(created).toHaveLength(1)
    expect(created[0].type).toBe('text/csv;charset=utf-8')
    // Asserted as bytes: decoding the blob back to a string drops the BOM, so
    // `text()` cannot tell the two cases apart. The BOM belongs to the caller
    // anyway - it is what makes Excel read a CSV as UTF-8, and it has no
    // business in a vCard.
    const bytes = new Uint8Array(await created[0].arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('a,b')
  })
})

describe('turning a contact name into a file name', () => {
  it('replaces the characters a filesystem refuses', () => {
    // An organisation card is an ordinary contact and a path separator.
    expect(safeFileName('AC/DC')).toBe('AC_DC')
    expect(safeFileName('a\\b?c%d*e:f|g"h<i>j')).toBe('a_b_c_d_e_f_g_h_i_j')
  })

  it('refuses to produce a hidden file', () => {
    // `.bashrc` as a download is invisible on a Unix desktop, and the user
    // would conclude the export silently failed.
    expect(safeFileName('.hidden')).toBe('hidden')
    expect(safeFileName('...')).toBe('contact')
  })

  it('strips control characters rather than embedding them in a name', () => {
    expect(safeFileName('Ada\u0000Lovelace')).toBe('Ada_Lovelace')
    expect(safeFileName('Ada\nLovelace')).toBe('Ada_Lovelace')
  })

  it('falls back when nothing usable is left', () => {
    expect(safeFileName('')).toBe('contact')
    expect(safeFileName('   ')).toBe('contact')
    expect(safeFileName('/', 'card')).toBe('_')
  })

  it('leaves an ordinary name alone, accents and all', () => {
    expect(safeFileName('Ada Lovelace')).toBe('Ada Lovelace')
    expect(safeFileName('José Núñez')).toBe('José Núñez')
  })
})

describe('the date stamp of a whole-book export', () => {
  it('is the ISO day, so exports sort by name', () => {
    expect(todayStamp(new Date('2026-06-20T22:30:00Z'))).toBe('2026-06-20')
  })
})
