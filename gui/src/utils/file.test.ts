import { afterEach, describe, expect, it, vi } from 'vitest'
import { selectDirectory } from './file'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('selectDirectory', () => {
  it('reports the files after the window regains focus and the user confirms the folder', () => {
    vi.useFakeTimers()
    const onSelect = vi.fn()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})

    selectDirectory(onSelect)
    const input = click.mock.contexts[0] as HTMLInputElement
    expect(input.hasAttribute('webkitdirectory')).toBe(true)
    window.dispatchEvent(new Event('focus'))
    vi.advanceTimersByTime(2000)
    expect(onSelect).not.toHaveBeenCalled()

    const file = new File(['runtime'], 'runner.html')
    Object.defineProperty(input, 'files', { value: [file] })
    input.dispatchEvent(new Event('change'))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith([file])
  })

  it.each([
    { dismissal: 'a cancel event', event: 'cancel' },
    { dismissal: 'an empty selection', event: 'change' },
    { dismissal: 'a dismissal without an event', event: null }
  ])('allows another selection after $dismissal', ({ event }) => {
    const onSelect = vi.fn()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})

    selectDirectory(onSelect)
    const dismissed = click.mock.contexts[0] as HTMLInputElement
    if (event != null) dismissed.dispatchEvent(new Event(event))
    expect(onSelect).not.toHaveBeenCalled()

    selectDirectory(onSelect)
    const confirmed = click.mock.contexts[1] as HTMLInputElement
    const file = new File(['runtime'], 'runner.html')
    Object.defineProperty(confirmed, 'files', { value: [file] })
    confirmed.dispatchEvent(new Event('change'))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith([file])
  })
})
