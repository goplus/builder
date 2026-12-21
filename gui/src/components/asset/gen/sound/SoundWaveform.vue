<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { formatDuration } from '@/utils/audio'
import { useUIVariables } from '@/components/ui'

const props = withDefaults(
  defineProps<{
    peaks: number[]
    /** Normalized playback progress in range `[0, 1]`. */
    progress: number
    /** Total audio duration in seconds, used for the live scrub time indicator. */
    duration?: number
    playing?: boolean
    disabled?: boolean
    label: string
  }>(),
  {
    duration: 0,
    playing: false,
    disabled: false
  }
)

const emit = defineEmits<{
  seek: [ratio: number]
}>()

const uiVariables = useUIVariables()
const trackRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const scrubbing = ref(false)
const hoverRatio = ref<number | null>(null)
const trackWidth = ref(0)

function clampRatio(ratio: number) {
  return Math.max(0, Math.min(1, ratio))
}

function ratioFromEvent(event: PointerEvent) {
  const el = trackRef.value
  if (el == null) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  return clampRatio((event.clientX - rect.left) / rect.width)
}

function handlePointerDown(event: PointerEvent) {
  if (props.disabled || event.button !== 0) return
  event.stopPropagation()
  const el = trackRef.value
  el?.setPointerCapture(event.pointerId)
  scrubbing.value = true
  const ratio = ratioFromEvent(event)
  hoverRatio.value = ratio
  if (!props.playing) {
    emit('seek', ratio)
  }
}

function handlePointerMove(event: PointerEvent) {
  if (props.disabled) return
  const ratio = ratioFromEvent(event)
  hoverRatio.value = ratio
  if (scrubbing.value && !props.playing) {
    emit('seek', ratio)
  }
}

function handlePointerUp(event: PointerEvent) {
  if (!scrubbing.value) return
  const el = trackRef.value
  if (el?.hasPointerCapture(event.pointerId)) {
    el.releasePointerCapture(event.pointerId)
  }
  const ratio = ratioFromEvent(event)
  scrubbing.value = false
  if (props.playing) {
    emit('seek', ratio)
  }
}

function handlePointerCancel(event: PointerEvent) {
  if (!scrubbing.value) return
  const el = trackRef.value
  if (el?.hasPointerCapture(event.pointerId)) {
    el.releasePointerCapture(event.pointerId)
  }
  scrubbing.value = false
}

function handlePointerLeave() {
  if (!scrubbing.value) {
    hoverRatio.value = null
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    event.preventDefault()
    emit('seek', clampRatio(props.progress + 0.05))
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    event.preventDefault()
    emit('seek', clampRatio(props.progress - 0.05))
  } else if (event.key === 'Home') {
    event.preventDefault()
    emit('seek', 0)
  } else if (event.key === 'End') {
    event.preventDefault()
    emit('seek', 1)
  }
}

const clampedProgress = computed(() => clampRatio(props.progress))
const activeRatio = computed(() =>
  scrubbing.value && hoverRatio.value != null ? hoverRatio.value : clampedProgress.value
)
const showPlayhead = computed(() => activeRatio.value > 0)
const showHoverLine = computed(() => {
  if (hoverRatio.value == null || props.disabled || scrubbing.value) return false
  if (activeRatio.value > 0 && Math.abs(hoverRatio.value - activeRatio.value) < 0.02) return false
  return true
})

const scrubTimeLabel = computed(() => {
  if (!scrubbing.value || hoverRatio.value == null || props.duration <= 0) return ''
  return formatDuration(hoverRatio.value * props.duration)
})

const scrubPillLeft = computed(() => {
  if (hoverRatio.value == null || trackWidth.value <= 0) return '50%'
  const rawX = hoverRatio.value * trackWidth.value
  const clampedX = Math.max(20, Math.min(trackWidth.value - 20, rawX))
  return `${clampedX}px`
})

/** Build a smooth symmetric waveform envelope matching XBuilder's native WaveformDisplay curve. */
function buildWavePath(ctx: CanvasRenderingContext2D, points: number[], width: number, height: number) {
  const count = points.length
  const midY = height / 2
  const maxAmp = Math.max(4, midY - 2)
  const minAmp = 1

  ctx.beginPath()
  if (count < 2) {
    ctx.rect(0, midY - minAmp, width, minAmp * 2)
    return
  }

  const step = width / (count - 1)
  const ampAt = (i: number) => Math.max(minAmp, Math.min(maxAmp, points[i] * maxAmp))

  ctx.moveTo(0, midY - ampAt(0))
  for (let i = 0; i < count - 1; i++) {
    const x0 = i * step
    const y0 = midY - ampAt(i)
    const x1 = (i + 1) * step
    const y1 = midY - ampAt(i + 1)
    const xc = (x0 + x1) / 2
    const yc = (y0 + y1) / 2
    ctx.quadraticCurveTo(x0, y0, xc, yc)
  }
  ctx.lineTo(width, midY - ampAt(count - 1))

  ctx.lineTo(width, midY + ampAt(count - 1))
  for (let i = count - 1; i > 0; i--) {
    const x0 = i * step
    const y0 = midY + ampAt(i)
    const x1 = (i - 1) * step
    const y1 = midY + ampAt(i - 1)
    const xc = (x0 + x1) / 2
    const yc = (y0 + y1) / 2
    ctx.quadraticCurveTo(x0, y0, xc, yc)
  }
  ctx.lineTo(0, midY + ampAt(0))
  ctx.closePath()
}

function draw() {
  const canvas = canvasRef.value
  if (canvas == null) return
  const ctx = canvas.getContext('2d')
  if (ctx == null) return

  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  trackWidth.value = rect.width
  const dpr = window.devicePixelRatio || 1
  const targetW = Math.round(rect.width * dpr)
  const targetH = Math.round(rect.height * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, rect.width, rect.height)

  const points = props.peaks
  const width = rect.width
  const height = rect.height

  // Base neutral wave silhouette
  buildWavePath(ctx, points, width, height)
  ctx.fillStyle = uiVariables.color.grey[500]
  ctx.fill()

  // Hover preview sweep ahead of current playhead
  const hover = !props.disabled ? hoverRatio.value : null
  const played = activeRatio.value
  if (hover != null && hover > played) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(played * width, 0, (hover - played) * width, height)
    ctx.clip()
    buildWavePath(ctx, points, width, height)
    ctx.fillStyle = uiVariables.color.primary[300]
    ctx.fill()
    ctx.restore()
  }

  // Played wave fill
  if (played > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, played * width, height)
    ctx.clip()
    buildWavePath(ctx, points, width, height)
    ctx.fillStyle = uiVariables.color.primary.main
    ctx.fill()
    ctx.restore()
  }

  ctx.restore()
}

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  draw()
  const el = canvasRef.value
  if (el == null || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => draw())
  resizeObserver.observe(el)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

watch(() => [props.peaks, props.progress, props.playing, props.disabled, hoverRatio.value, scrubbing.value], draw)
</script>

<template>
  <div
    ref="trackRef"
    v-radar="{
      name: 'sound-waveform',
      desc: 'Click or drag to seek audio playback',
      attrs: { name: label }
    }"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(activeRatio * 100)"
    class="sound-waveform relative z-10 h-10 w-full flex items-center touch-none select-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-main"
    :class="disabled ? 'cursor-default' : scrubbing ? 'cursor-grabbing' : 'cursor-pointer'"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerCancel"
    @pointerleave="handlePointerLeave"
    @click.stop
    @keydown="handleKeydown"
  >
    <canvas ref="canvasRef" class="h-full w-full block" aria-hidden="true" />

    <span
      v-if="showPlayhead"
      aria-hidden="true"
      class="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-primary-600"
      :style="{ left: `${activeRatio * 100}%` }"
    />

    <span
      v-if="showHoverLine && hoverRatio != null"
      aria-hidden="true"
      class="pointer-events-none absolute top-1 bottom-1 w-px -translate-x-1/2 rounded-full bg-grey-700/70"
      :style="{ left: `${hoverRatio * 100}%` }"
    />

    <Transition name="scrub-pill">
      <span
        v-if="scrubbing && scrubTimeLabel !== ''"
        aria-hidden="true"
        class="scrub-pill pointer-events-none absolute -top-7 -translate-x-1/2 rounded-sm bg-grey-1000 px-1.5 py-0.5 text-2xs font-medium text-grey-100 tabular-nums shadow-sm"
        :style="{ left: scrubPillLeft }"
      >
        {{ scrubTimeLabel }}
      </span>
    </Transition>
  </div>
</template>

<style scoped>
.scrub-pill {
  transform-origin: bottom center;
}

.scrub-pill-enter-active {
  transition:
    opacity 140ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.scrub-pill-leave-active {
  transition:
    opacity 120ms ease-out,
    transform 120ms ease-out;
}

.scrub-pill-enter-from,
.scrub-pill-leave-to {
  opacity: 0;
  transform: translate(-50%, 3px) scale(0.92);
}

@media (prefers-reduced-motion: reduce) {
  .scrub-pill-enter-active,
  .scrub-pill-leave-active {
    transition: opacity 120ms ease;
  }

  .scrub-pill-enter-from,
  .scrub-pill-leave-to {
    transform: translate(-50%, 0);
  }
}
</style>
