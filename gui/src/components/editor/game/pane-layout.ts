import { clamp } from 'lodash'
import type { ViewportSize } from '@/models/game/project'
import { defaultSidebarWidth, minEditorWidthWithTools, minSidebarWidth } from '@/components/xgo-code-editor/layout'

// A 400px five-card sprite list, a 16px gap and the 80px stage panel.
export const defaultPreviewWidth = 496

export function getClassicPaneLayout(
  containerWidth: number,
  viewport: ViewportSize,
  preferredCodeWidth: number | null
) {
  if (viewport.width * 3 !== viewport.height * 4) return null
  const availableWidth = Math.max(containerWidth - 16, defaultPreviewWidth + minSidebarWidth + minEditorWidthWithTools)
  const maxCodeWidth = availableWidth - defaultPreviewWidth
  const minCodeWidth = Math.min(defaultSidebarWidth + minEditorWidthWithTools, maxCodeWidth)
  const codeWidth = clamp(preferredCodeWidth ?? maxCodeWidth, minCodeWidth, maxCodeWidth)
  return { minCodeWidth, maxCodeWidth, codeWidth, previewWidth: availableWidth - codeWidth }
}
