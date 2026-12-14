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
    expect(getClassicPaneLayout(1248, classic, 1408)?.previewWidth).toBe(496)
  })

  it.each([
    [1248, 696, 7],
    [1408, 808, 9],
    [1888, 808, 9]
  ])('limits the preview in a %ipx container to %ipx with %i cards per row', (width, previewWidth, spriteColumns) => {
    expect(getClassicPaneLayout(width, classic, 0)).toMatchObject({ previewWidth, spriteColumns })
    expect(getClassicPaneLayout(width, classic, null)).toMatchObject({ previewWidth: 496, spriteColumns: 5 })
  })

  it('fits a previously selected width to a narrower container', () => {
    expect(getClassicPaneLayout(1000, classic, 900)).toMatchObject({ codeWidth: 488, previewWidth: 496 })
  })

  it.each([
    [574, 6],
    [652, 7],
    [730, 8],
    [808, 9]
  ])('fits %ipx of preview width with %i columns at the breakpoint', (previewWidth, columns) => {
    const codeWidth = 1408 - 16 - previewWidth
    expect(getClassicPaneLayout(1408, classic, codeWidth + 1)?.spriteColumns).toBe(columns - 1)
    expect(getClassicPaneLayout(1408, classic, codeWidth)?.spriteColumns).toBe(columns)
  })

  it.each([768, 868, 927])('stacks the five-column preview above the full-width code pane at %ipx', (width) => {
    expect(getClassicPaneLayout(width, classic, 600)).toMatchObject({
      stacked: true,
      codeWidth: width,
      previewWidth: width,
      spriteColumns: 5
    })
  })

  it('uses side-by-side panes as soon as both fit', () => {
    expect(getClassicPaneLayout(928, classic, null)).toMatchObject({
      stacked: false,
      codeWidth: 416,
      previewWidth: 496
    })
  })

  it.each([
    { width: 1600, height: 900 },
    { width: 900, height: 1600 }
  ])('preserves the existing layout for other aspect ratios', (viewport) => {
    expect(getClassicPaneLayout(1248, viewport, null)).toBeNull()
  })
})
