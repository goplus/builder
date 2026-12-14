import { clamp } from 'lodash'
import type { ViewportSize } from '@/models/game/project'

export const defaultPreviewWidth = 496

export function getClassicPaneLayout(
  containerWidth: number,
  viewport: ViewportSize,
  preferredCodeWidth: number | null
) {
  if (viewport.width * 3 !== viewport.height * 4) return null
  const availableWidth = Math.max(0, containerWidth - 16) // Gap between the two panes
  const minCodeWidth = Math.min(384, availableWidth)
  const maxCodeWidth = Math.max(minCodeWidth, availableWidth - 320)
  const codeWidth = clamp(preferredCodeWidth ?? availableWidth - defaultPreviewWidth, minCodeWidth, maxCodeWidth)
  return { minCodeWidth, maxCodeWidth, codeWidth, previewWidth: availableWidth - codeWidth }
}
