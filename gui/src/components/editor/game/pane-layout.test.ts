import { describe, expect, it } from 'vitest'
import { getClassicPaneLayout } from './pane-layout'

describe('4:3 editor pane layout', () => {
  const classic = { width: 480, height: 360 }

  it.each([
    [928, 416],
    [1000, 488],
    [1248, 736],
    [1408, 896],
    [1888, 1376]
  ])('keeps the preview at 496px and gives the remaining space to code in a %ipx container', (width, codeWidth) => {
    expect(getClassicPaneLayout(width, classic)).toEqual({ stacked: false, previewWidth: 496, codeWidth })
  })

  it.each([768, 868, 927])('stacks the five-column preview above the full-width code pane at %ipx', (width) => {
    expect(getClassicPaneLayout(width, classic)).toEqual({
      stacked: true,
      codeWidth: width,
      previewWidth: width
    })
  })

  it.each([
    { width: 1600, height: 900 },
    { width: 900, height: 1600 }
  ])('preserves the existing layout for other aspect ratios', (viewport) => {
    expect(getClassicPaneLayout(1248, viewport)).toBeNull()
  })
})
