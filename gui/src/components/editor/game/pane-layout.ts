import { clamp } from 'lodash'
import type { ViewportSize } from '@/models/game/project'
import { defaultSidebarWidth, minEditorWidthWithTools, minSidebarWidth } from '@/components/xgo-code-editor/layout'

const cardWidth = 72
const minColumns = 5
const maxColumns = 9
// Stage, panel gap, and the sprite list's two 8px insets.
const fixedWidth = 72 + 16 + 2 * 8
// Start with 8px between cards. Each additional column needs a card and a 6px gap.
export const defaultPreviewWidth = fixedWidth + minColumns * cardWidth + (minColumns - 1) * 8
const columnStep = cardWidth + 6
const maxPreviewWidth = defaultPreviewWidth + (maxColumns - minColumns) * columnStep

export function getClassicPaneLayout(
  containerWidth: number,
  viewport: ViewportSize,
  preferredCodeWidth: number | null
) {
  if (viewport.width * 3 !== viewport.height * 4) return null
  const availableWidth = containerWidth - 16
  if (availableWidth < defaultPreviewWidth + minSidebarWidth + minEditorWidthWithTools) {
    return {
      stacked: true,
      previewWidth: containerWidth,
      codeWidth: containerWidth,
      minCodeWidth: containerWidth,
      maxCodeWidth: containerWidth,
      spriteColumns: minColumns
    }
  }
  const maxCodeWidth = availableWidth - defaultPreviewWidth
  const minCodeWidth = Math.max(
    availableWidth - maxPreviewWidth,
    Math.min(defaultSidebarWidth + minEditorWidthWithTools, maxCodeWidth)
  )
  const codeWidth = clamp(preferredCodeWidth ?? maxCodeWidth, minCodeWidth, maxCodeWidth)
  const previewWidth = availableWidth - codeWidth
  const spriteColumns = minColumns + Math.floor((previewWidth - defaultPreviewWidth) / columnStep)
  return { stacked: false, minCodeWidth, maxCodeWidth, codeWidth, previewWidth, spriteColumns }
}
