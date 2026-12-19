import { describe, it, expect } from 'vitest'
import { useConfirm } from './useConfirm'

/**
 * The composable exists so a handler can stay `if (!(await ask(q))) return`
 * after the question moved from `window.confirm` to a dialog (issue #74). What
 * matters is that the promise always settles: a handler awaiting a question
 * nobody can answer any more is a row that can never be deleted again, with no
 * error anywhere to say why.
 */
describe('useConfirm', () => {
  it('resolves true when the question is accepted', async () => {
    const confirm = useConfirm()
    const answered = confirm.ask('Delete it?')

    expect(confirm.pending.value).toEqual({ question: 'Delete it?' })
    confirm.accept()

    expect(await answered).toBe(true)
    // Nothing left on screen once it is answered.
    expect(confirm.pending.value).toBeNull()
  })

  it('resolves false when it is declined', async () => {
    const confirm = useConfirm()
    const answered = confirm.ask('Delete it?')
    confirm.decline()

    expect(await answered).toBe(false)
    expect(confirm.pending.value).toBeNull()
  })

  it('takes the detail and the button label a dialog needs', () => {
    const confirm = useConfirm()
    confirm.ask({ question: 'Delete the book?', detail: '3 contacts go too', confirmText: 'Erase' })

    expect(confirm.pending.value).toEqual({
      question: 'Delete the book?',
      detail: '3 contacts go too',
      confirmText: 'Erase'
    })
  })

  it('declines a question that a second one replaces, instead of leaving it hanging', async () => {
    const confirm = useConfirm()
    const first = confirm.ask('Delete the first?')
    const second = confirm.ask('Delete the second?')

    // Only one dialog can be on screen, so the first question is no longer
    // answerable. Its caller is awaiting it: it has to get an answer, and the
    // only safe answer to a destructive question nobody confirmed is no.
    expect(await first).toBe(false)
    expect(confirm.pending.value).toEqual({ question: 'Delete the second?' })

    confirm.accept()
    expect(await second).toBe(true)
  })

  it('does nothing when answered with no question open', () => {
    const confirm = useConfirm()

    // A stray `@confirm` from a dialog mid-teardown must not throw.
    expect(() => confirm.accept()).not.toThrow()
    expect(confirm.pending.value).toBeNull()
  })

  it('answers the second question without re-answering the first', async () => {
    const confirm = useConfirm()
    const first = confirm.ask('Delete A?')
    confirm.accept()
    expect(await first).toBe(true)

    const second = confirm.ask('Delete B?')
    confirm.decline()
    expect(await second).toBe(false)
  })
})
