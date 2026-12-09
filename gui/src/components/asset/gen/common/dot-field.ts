import { onScopeDispose, ref } from 'vue'

export type LoadingDot = { x: number; y: number; radius: number; alpha: number }

export const dotFramesPerSecond = 30
const defaultCellSize = 20
const alphaBuckets = 20

/** Prepares a 2D canvas at device pixel ratio, or returns null when there is nothing to draw on. */
export function prepareCanvas(el: HTMLCanvasElement, { width, height }: { width: number; height: number }) {
  if (width === 0 || height === 0) return null
  const ctx = el.getContext('2d')
  if (ctx == null) return null
  const pixelRatio = window.devicePixelRatio
  el.width = Math.round(width * pixelRatio)
  el.height = Math.round(height * pixelRatio)
  ctx.scale(pixelRatio, pixelRatio)
  return ctx
}

/** Paints dots grouped into quantized alpha buckets to minimize canvas fill calls per frame. */
export function paintDots(ctx: CanvasRenderingContext2D, color: string, dots: LoadingDot[]) {
  const buckets: LoadingDot[][] = Array.from({ length: alphaBuckets + 1 }, () => [])
  for (const dot of dots) {
    const level = Math.round(dot.alpha * alphaBuckets)
    if (level > 0) buckets[Math.min(alphaBuckets, level)].push(dot)
  }
  ctx.fillStyle = color
  for (let level = 1; level <= alphaBuckets; level++) {
    const group = buckets[level]
    if (group.length === 0) continue
    ctx.globalAlpha = level / alphaBuckets
    ctx.beginPath()
    for (const dot of group) {
      ctx.moveTo(dot.x + dot.radius, dot.y)
      ctx.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2)
    }
    ctx.fill()
  }
}

export function useReducedMotion() {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)')
  const reducedMotion = ref(query.matches)
  const update = () => (reducedMotion.value = query.matches)
  query.addEventListener('change', update)
  onScopeDispose(() => query.removeEventListener('change', update))
  return reducedMotion
}

function getGrid(width: number, height: number, compact: boolean) {
  if (compact) {
    const spacing = 12
    const columns = Math.max(1, Math.floor((width - 16) / spacing) + 1)
    const rows = Math.max(1, Math.floor((height - 16) / spacing) + 1)
    return {
      columns,
      rows,
      spacing,
      radius: 1.2,
      x: (width - (columns - 1) * spacing) / 2,
      y: (height - (rows - 1) * spacing) / 2
    }
  }
  const statusHeight = 32
  const inset = 8
  const odd = (value: number) => Math.max(5, value - (value % 2 === 0 ? 1 : 0))
  const columns = odd(Math.floor(width / defaultCellSize))
  const rows = odd(Math.floor((height - statusHeight) / defaultCellSize))
  const scale = Math.min(
    (width - inset) / ((columns - 1) * defaultCellSize),
    (height - statusHeight - inset) / ((rows - 1) * defaultCellSize)
  )
  const spacing = defaultCellSize * scale
  return {
    columns,
    rows,
    spacing,
    radius: 1.7 * scale,
    x: (width - (columns - 1) * spacing) / 2,
    y: (height - statusHeight - (rows - 1) * spacing) / 2
  }
}

function smooth(value: number) {
  return value * value * (3 - 2 * value)
}

// A single connected light field deforms continuously instead of splitting into competing patches.
function lightIntensity(nx: number, ny: number, time: number, seed: number) {
  const phase = seed * Math.PI * 2
  const centerX = 0.5 + Math.sin(time * 0.75 + phase) * 0.24
  const centerY = 0.5 + Math.sin(time * 0.53 + phase * 0.7) * 0.2
  const dx = (nx - centerX + Math.sin(ny * 3 + time * 0.55) * 0.08) / 0.64
  const dy = (ny - centerY) / (0.58 + Math.sin(time * 0.4 + phase) * 0.05)
  const field = Math.exp(-2 * (dx * dx + dy * dy))
  return smooth(Math.max(0, Math.min(1, (field - 0.12) / 0.48)))
}

/**
 * Computes one frame of dots for the loading canvas.
 * @returns The dots to paint, or null when the viewport is too small to draw.
 */
export function fieldDots(options: {
  width: number
  height: number
  compact: boolean
  seed: number
  time: number
  reduced: boolean
}): LoadingDot[] | null {
  const { width, height, compact, seed, time, reduced } = options
  if (width <= 0 || height <= 0) return null
  const grid = getGrid(width, height, compact)
  if (grid.spacing < 1) return null
  const firstRow = compact ? 0 : Math.ceil(-grid.y / grid.spacing)
  const firstColumn = compact ? 0 : Math.ceil(-grid.x / grid.spacing)
  const rowCount = compact ? grid.rows : Math.ceil((height - grid.y) / grid.spacing)
  const columnCount = compact ? grid.columns : Math.ceil((width - grid.x) / grid.spacing)
  const dots: LoadingDot[] = []
  for (let row = firstRow; row < rowCount; row++) {
    for (let column = firstColumn; column < columnCount; column++) {
      const x = grid.x + column * grid.spacing
      const y = grid.y + row * grid.spacing
      const alpha = reduced ? 0.45 : 0.04 + lightIntensity(x / width, y / height, time, seed) * 0.96
      dots.push({ x, y, radius: grid.radius, alpha })
    }
  }
  return dots
}
