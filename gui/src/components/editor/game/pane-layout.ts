import { clamp } from 'lodash'
import type { ViewportSize } from '@/models/game/project'
import { defaultSidebarWidth, minEditorWidthWithTools } from '@/components/xgo-code-editor/layout'

export const defaultPreviewWidth = 496

export function getClassicPaneLayout(
  containerWidth: number,
  viewport: ViewportSize,
  preferredCodeWidth: number | null
) {
  if (viewport.width * 3 !== viewport.height * 4) return null
  const availableWidth = Math.max(0, containerWidth - 16) // Gap between the two panes
  // Keep the running controls visible in the preview, even when the snippets need to shrink.
  const maxCodeWidth = Math.max(0, availableWidth - 320)
  const minCodeWidth = Math.min(defaultSidebarWidth + minEditorWidthWithTools, maxCodeWidth)
  const codeWidth = clamp(preferredCodeWidth ?? availableWidth - defaultPreviewWidth, minCodeWidth, maxCodeWidth)
  return { minCodeWidth, maxCodeWidth, codeWidth, previewWidth: availableWidth - codeWidth }
}
