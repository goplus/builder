<script lang="ts">
import type { LoadingDot } from './dot-field'

export type DotFrame = {
  width: number
  height: number
  seed: number
  started: number
  reduced: boolean
  now: number
}
export type DotRenderer = (frame: DotFrame) => LoadingDot[] | null
</script>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import { useUIVariables } from '@/components/ui'
import {
  compactGrid,
  defaultCellSize,
  defaultGrid,
  dotFramesPerSecond,
  fieldDots,
  paintDots,
  prepareCanvas,
  useReducedMotion
} from './dot-field'

const props = withDefaults(
  defineProps<{
    cover?: boolean
    visible?: boolean
    compact?: boolean
    dots?: DotRenderer | null
    animateUntil?: number
  }>(),
  {
    cover: false,
    visible: true,
    compact: false,
    dots: null,
    animateUntil: Infinity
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

let wakeAnimation: (() => void) | null = null
watch(
  () => props.animateUntil,
  () => wakeAnimation?.()
)

watch([motion, size, reducedMotion, () => props.dots], ([motion, dimensions, reduced, customDots], _, onCleanup) => {
  const el = canvas.value
  if (el == null || motion == null || dimensions == null) return
  const ctx = prepareCanvas(el, dimensions)
  if (ctx == null) return
  const { width, height } = dimensions
  const { seed, started } = motion
  const grid = props.compact ? compactGrid(width, height) : defaultGrid(width, height)
  const radius = props.compact ? 1.2 : 1.7 * (grid.spacing / defaultCellSize)
  let frame: number | null = null
  let lastPaintedFrame = -1

  const draw = (now: number) => {
    frame = null
    const until = reduced ? 0 : props.animateUntil
    const frameIndex = Math.floor((now * dotFramesPerSecond) / 1000)
    if (frameIndex > lastPaintedFrame || now >= until) {
      const rendered =
        customDots != null
          ? customDots({ width, height, seed, started, reduced, now })
          : fieldDots({
              width,
              height,
              grid,
              clipped: props.compact,
              radius,
              seed,
              time: reduced ? 0 : (now - started) / 1000,
              reduced
            })
      ctx.clearRect(0, 0, width, height)
      if (rendered == null) return
      paintDots(ctx, uiVariables.color.primary.main, rendered)
      lastPaintedFrame = frameIndex
    }
    if (now < until) frame = requestAnimationFrame(draw)
  }

  wakeAnimation = () => {
    if (frame == null && !reduced) draw(performance.now())
  }
  draw(performance.now())
  onCleanup(() => {
    wakeAnimation = null
    if (frame != null) cancelAnimationFrame(frame)
  })
})
</script>

<template>
  <Transition name="generation" :css="!reducedMotion" :duration="reducedMotion ? 0 : { enter: 0, leave: 500 }">
    <div v-if="visible" class="gen-loading" :class="{ cover }">
      <canvas ref="canvas" class="flow" aria-hidden="true"></canvas>
      <slot name="overlay" :size="size">
        <div v-if="$slots.default != null" class="message text-xs text-hint-2" role="status" aria-live="polite">
          <slot></slot>
        </div>
      </slot>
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
