import { describe, expect, it } from 'vitest'
import { getClassicPaneLayout } from './pane-layout'

describe('4:3 editor pane layout', () => {
  const classic = { width: 480, height: 360 }

  it.each([1248, 1408])('resizes both panes in a %ipx container', (width) => {
    const initial = getClassicPaneLayout(width, classic, null)!
    expect(initial.previewWidth).toBe(496)
    const resized = getClassicPaneLayout(width, classic, initial.codeWidth - 100)!
    expect(resized.previewWidth).toBe(596)
    expect(resized.codeWidth + resized.previewWidth + 16).toBe(width)
  })

  it('fits the default snippets, text editor and tools at the right limit', () => {
    expect(getClassicPaneLayout(1248, classic, 0)?.codeWidth).toBe(280 + 200 + 56)
    expect(getClassicPaneLayout(1248, classic, 1408)?.previewWidth).toBe(320)
  })

  it('fits a previously selected width to a narrower container', () => {
    expect(getClassicPaneLayout(800, classic, 900)).toMatchObject({ codeWidth: 464, previewWidth: 320 })
    expect(getClassicPaneLayout(720, classic, 900)).toMatchObject({ codeWidth: 384, previewWidth: 320 })
  })

  it.each([
    { width: 1600, height: 900 },
    { width: 900, height: 1600 }
  ])('preserves the existing layout for other aspect ratios', (viewport) => {
    expect(getClassicPaneLayout(1248, viewport, null)).toBeNull()
  })
})
