<script lang="ts">
type LoadingDot = { x: number; y: number; radius: number; alpha: number }

const dotFramesPerSecond = 30
const alphaBuckets = 20

function prepareCanvas(el: HTMLCanvasElement, { width, height }: { width: number; height: number }) {
  if (width === 0 || height === 0) return null
  const ctx = el.getContext('2d')
  if (ctx == null) return null
  const pixelRatio = window.devicePixelRatio
  el.width = Math.round(width * pixelRatio)
  el.height = Math.round(height * pixelRatio)
  ctx.scale(pixelRatio, pixelRatio)
  return ctx
}

function paintDots(ctx: CanvasRenderingContext2D, color: string, dots: LoadingDot[]) {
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

function fieldDots(options: {
  width: number
  height: number
  compact: boolean
  seed: number
  time: number
  reduced: boolean
}): LoadingDot[] | null {
  const { width, height, compact, seed, time, reduced } = options
  if (width <= 0 || height <= 0) return null
  const spacing = compact ? 12 : 20
  const radius = compact ? 1.2 : 1.7
  const columns = Math.max(1, Math.floor((width - 16) / spacing) + 1)
  const rows = Math.max(1, Math.floor((height - 16) / spacing) + 1)
  const startX = (width - (columns - 1) * spacing) / 2
  const startY = (height - (rows - 1) * spacing) / 2
  const dots: LoadingDot[] = []
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = startX + column * spacing
      const y = startY + row * spacing
      const alpha = reduced ? 0.45 : 0.04 + lightIntensity(x / width, y / height, time, seed) * 0.96
      dots.push({ x, y, radius, alpha })
    }
  }
  return dots
}
</script>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useContentSize, useReducedMotion } from '@/utils/dom'
import { useUIVariables } from '@/components/ui'

const props = withDefaults(
  defineProps<{
    cover?: boolean
    visible?: boolean
    compact?: boolean
  }>(),
  {
    cover: false,
    visible: true,
    compact: false
  }
)

const reducedMotion = useReducedMotion()
const canvas = ref<HTMLCanvasElement | null>(null)
const size = useContentSize(canvas)
const uiVariables = useUIVariables()
// Keep one motion seed per loading session, including when the preview resizes.
const motion = ref<{ seed: number; started: number } | null>(null)
watch([canvas, () => props.compact], ([el, compact]) => {
  motion.value =
    el == null ? null : { seed: compact ? 0 : Math.random() * 1024, started: compact ? 0 : performance.now() }
})

watch([motion, size, reducedMotion], ([currentMotion, dimensions, reduced], _, onCleanup) => {
  const el = canvas.value
  if (el == null || currentMotion == null || dimensions == null) return
  const ctx = prepareCanvas(el, dimensions)
  if (ctx == null) return
  const { width, height } = dimensions
  const { seed, started } = currentMotion
  let frame: number | null = null
  let lastPaintedFrame = -1

  const draw = (now: number) => {
    frame = null
    const frameIndex = Math.floor((now * dotFramesPerSecond) / 1000)
    if (frameIndex > lastPaintedFrame || reduced) {
      const dots = fieldDots({
        width,
        height,
        compact: props.compact,
        seed,
        time: reduced ? 0 : (now - started) / 1000,
        reduced
      })
      ctx.clearRect(0, 0, width, height)
      if (dots == null) return
      paintDots(ctx, uiVariables.color.primary.main, dots)
      lastPaintedFrame = frameIndex
    }
    if (!reduced) frame = requestAnimationFrame(draw)
  }

  draw(performance.now())
  onCleanup(() => {
    if (frame != null) cancelAnimationFrame(frame)
  })
})
</script>

<template>
  <Transition name="generation" :css="!reducedMotion" :duration="reducedMotion ? 0 : { enter: 0, leave: 500 }">
    <div v-if="visible" class="gen-loading" :class="{ cover }">
      <canvas ref="canvas" class="flow" aria-hidden="true"></canvas>
      <div v-if="$slots.default != null" class="message text-xs text-hint-2" role="status" aria-live="polite">
        <slot></slot>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.gen-loading {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: var(--ui-border-radius-md);
  background: var(--ui-color-grey-200);
}

.gen-loading.cover {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.flow {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.message {
  position: absolute;
  right: 16px;
  bottom: 8px;
  left: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
}

.generation-leave-active,
.generation-leave-active * {
  pointer-events: none;
}

.generation-leave-active {
  transition: opacity 500ms ease-in-out;
}

.generation-leave-to {
  opacity: 0;
}
</style>
