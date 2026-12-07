export function getFullscreenToolbarOrientation(
  viewport: { width: number; height: number },
  aspectRatio: number,
  minSpace: { right: number; top: number }
): 'right' | 'top' | null {
  const gameWidth = Math.min(viewport.width, viewport.height * aspectRatio)
  const gameHeight = gameWidth / aspectRatio

  if ((viewport.width - gameWidth) / 2 >= minSpace.right) return 'right'
  if ((viewport.height - gameHeight) / 2 >= minSpace.top) return 'top'
  return null
}
