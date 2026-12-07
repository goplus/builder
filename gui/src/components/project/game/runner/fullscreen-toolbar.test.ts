import { describe, expect, it } from 'vitest'
import { getFullscreenToolbarOrientation } from './fullscreen-toolbar'

describe('fullscreen toolbar placement', () => {
  it.each([
    { name: '4:3 in a wide viewport', aspectRatio: 4 / 3, width: 1600, height: 600, expected: 'right' },
    { name: '4:3 in a tall viewport', aspectRatio: 4 / 3, width: 600, height: 1600, expected: 'top' },
    { name: '4:3 in a matching viewport', aspectRatio: 4 / 3, width: 1200, height: 900, expected: null },
    { name: '16:9 in a wide viewport', aspectRatio: 16 / 9, width: 1600, height: 600, expected: 'right' },
    { name: '16:9 in a tall viewport', aspectRatio: 16 / 9, width: 600, height: 1600, expected: 'top' },
    { name: '16:9 in a matching viewport', aspectRatio: 16 / 9, width: 1600, height: 900, expected: null },
    { name: '9:16 in a wide viewport', aspectRatio: 9 / 16, width: 1600, height: 600, expected: 'right' },
    { name: '9:16 in a tall viewport', aspectRatio: 9 / 16, width: 600, height: 1600, expected: 'top' },
    { name: '9:16 in a matching viewport', aspectRatio: 9 / 16, width: 900, height: 1600, expected: null }
  ])('uses natural space for $name', ({ aspectRatio, width, height, expected }) => {
    expect(getFullscreenToolbarOrientation({ width, height }, aspectRatio, { right: 80, top: 80 })).toBe(expected)
  })

  it.each([
    { required: 100, expected: 'right' },
    { required: 101, expected: null }
  ])('requires $required px of right-side space', ({ required, expected }) => {
    expect(getFullscreenToolbarOrientation({ width: 1000, height: 600 }, 4 / 3, { right: required, top: 1 })).toBe(
      expected
    )
  })

  it.each([
    { required: 275, expected: 'top' },
    { required: 276, expected: null }
  ])('requires $required px of top space', ({ required, expected }) => {
    expect(getFullscreenToolbarOrientation({ width: 600, height: 1000 }, 4 / 3, { right: 1, top: required })).toBe(
      expected
    )
  })

  it('recalculates placement when the viewport is resized', () => {
    const minSpace = { right: 80, top: 80 }
    expect(getFullscreenToolbarOrientation({ width: 1600, height: 600 }, 4 / 3, minSpace)).toBe('right')
    expect(getFullscreenToolbarOrientation({ width: 600, height: 1600 }, 4 / 3, minSpace)).toBe('top')
    expect(getFullscreenToolbarOrientation({ width: 1200, height: 900 }, 4 / 3, minSpace)).toBeNull()
  })
})
