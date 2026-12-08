import { onScopeDispose, ref } from 'vue'

export type LoadingDot = { x: number; y: number; radius: number; alpha: number }
export type DotGrid = { columns: number; rows: number; spacing: number; x: number; y: number }

export const defaultCellSize = 20
export const dotFramesPerSecond = 30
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

export function compactGrid(width: number, height: number): DotGrid {
  const spacing = 12
  const columns = Math.max(1, Math.floor((width - 16) / spacing) + 1)
  const rows = Math.max(1, Math.floor((height - 16) / spacing) + 1)
  return {
    columns,
    rows,
    spacing,
    x: (width - (columns - 1) * spacing) / 2,
    y: (height - (rows - 1) * spacing) / 2
  }
}

export function defaultGrid(width: number, height: number): DotGrid {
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

function dotRange(grid: DotGrid, width: number, height: number, clipped: boolean) {
  return {
    firstRow: clipped ? 0 : Math.ceil(-grid.y / grid.spacing),
    firstColumn: clipped ? 0 : Math.ceil(-grid.x / grid.spacing),
    rowCount: clipped ? grid.rows : Math.ceil((height - grid.y) / grid.spacing),
    columnCount: clipped ? grid.columns : Math.ceil((width - grid.x) / grid.spacing)
  }
}

/**
 * Computes one frame of dots across the given grid.
 * @returns The dots to paint, or null when the spacing is collapsed below 1px.
 */
export function fieldDots(options: {
  width: number
  height: number
  grid: DotGrid
  clipped: boolean
  radius: number
  seed: number
  time: number
  reduced: boolean
  blend?: number
  targetAlpha?: ((row: number, column: number) => number) | null
}): LoadingDot[] | null {
  const { width, height, grid, clipped, radius, seed, time, reduced, blend = 0, targetAlpha } = options
  if (grid.spacing < 1 || width <= 0 || height <= 0) return null
  const { firstRow, firstColumn, rowCount, columnCount } = dotRange(grid, width, height, clipped)
  const dots: LoadingDot[] = []
  for (let row = firstRow; row < rowCount; row++) {
    for (let column = firstColumn; column < columnCount; column++) {
      const x = grid.x + column * grid.spacing
      const y = grid.y + row * grid.spacing
      let alpha = targetAlpha == null ? 0 : targetAlpha(row, column)
      if (blend < 1) {
        const loading = reduced ? 0.45 : 0.04 + lightIntensity(x / width, y / height, time, seed) * 0.96
        alpha = loading + (alpha - loading) * blend
      }
      dots.push({ x, y, radius, alpha })
    }
  }
  return dots
}
