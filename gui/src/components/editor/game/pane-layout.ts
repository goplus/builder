import type { ViewportSize } from '@/models/game/project'
import { minEditorWidthWithTools, minSidebarWidth } from '@/components/xgo-code-editor/layout'

const cardWidth = 72
const spriteColumns = 5
// Stage, panel gap, and the sprite list's two 8px insets.
const fixedWidth = 72 + 16 + 2 * 8
export const defaultPreviewWidth = fixedWidth + spriteColumns * cardWidth + (spriteColumns - 1) * 8

export function getClassicPaneLayout(containerWidth: number, viewport: ViewportSize) {
  if (viewport.width * 3 !== viewport.height * 4) return null
  const codeWidth = containerWidth - defaultPreviewWidth - 16
  if (codeWidth < minSidebarWidth + minEditorWidthWithTools) {
    return { stacked: true, previewWidth: containerWidth, codeWidth: containerWidth }
  }
  return { stacked: false, previewWidth: defaultPreviewWidth, codeWidth }
}
