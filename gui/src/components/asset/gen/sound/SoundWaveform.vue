<script lang="ts">
function clampRatio(ratio: number) {
  return Math.max(0, Math.min(1, ratio))
}

function buildWavePath(ctx: CanvasRenderingContext2D, points: number[], width: number, height: number) {
  const count = points.length
  const midY = height / 2
  const maxAmp = Math.max(4, midY - 2)

  ctx.beginPath()
  if (count < 2) {
    ctx.rect(0, midY - 1, width, 2)
    return
  }

  const step = width / (count - 1)
  const ampAt = (i: number) => Math.max(1, Math.min(maxAmp, points[i] * maxAmp))

  ctx.moveTo(0, midY - ampAt(0))
  for (let i = 0; i < count - 1; i++) {
    const x0 = i * step
    const y0 = midY - ampAt(i)
    const x1 = (i + 1) * step
    const y1 = midY - ampAt(i + 1)
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  ctx.lineTo(width, midY - ampAt(count - 1))
  ctx.lineTo(width, midY + ampAt(count - 1))
  for (let i = count - 1; i > 0; i--) {
    const x0 = i * step
    const y0 = midY + ampAt(i)
    const x1 = (i - 1) * step
    const y1 = midY + ampAt(i - 1)
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  ctx.lineTo(0, midY + ampAt(0))
  ctx.closePath()
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import { useUIVariables } from '@/components/ui'

const props = withDefaults(
  defineProps<{
    peaks: number[]
    /** Normalized playback progress in range `[0, 1]`. */
    progress: number
    playing?: boolean
    disabled?: boolean
    label: string
  }>(),
  {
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
const canvasSize = useContentSize(canvasRef)
const scrubRatio = ref<number | null>(null)

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) scrubRatio.value = null
  }
)

function ratioFromEvent(event: PointerEvent) {
  const rect = trackRef.value?.getBoundingClientRect()
  if (rect == null || rect.width <= 0) return 0
  return clampRatio((event.clientX - rect.left) / rect.width)
}

function releaseCapture(event: PointerEvent) {
  const el = trackRef.value
  if (el?.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
}

function handlePointerDown(event: PointerEvent) {
  if (props.disabled || event.button !== 0) return
  event.stopPropagation()
  trackRef.value?.setPointerCapture(event.pointerId)
  const ratio = ratioFromEvent(event)
  scrubRatio.value = ratio
  if (!props.playing) emit('seek', ratio)
}

function handlePointerMove(event: PointerEvent) {
  if (props.disabled || scrubRatio.value == null) return
  const ratio = ratioFromEvent(event)
  scrubRatio.value = ratio
  if (!props.playing) emit('seek', ratio)
}

function handlePointerUp(event: PointerEvent) {
  if (scrubRatio.value == null) return
  releaseCapture(event)
  const ratio = ratioFromEvent(event)
  scrubRatio.value = null
  if (props.playing || ratio !== clampedProgress.value) emit('seek', ratio)
}

function handlePointerCancel(event: PointerEvent) {
  if (scrubRatio.value == null) return
  releaseCapture(event)
  scrubRatio.value = null
}

function handleKeydown(event: KeyboardEvent) {
  if (props.disabled) return
  const keySeek: Record<string, number> = {
    ArrowRight: clampRatio(props.progress + 0.05),
    ArrowUp: clampRatio(props.progress + 0.05),
    ArrowLeft: clampRatio(props.progress - 0.05),
    ArrowDown: clampRatio(props.progress - 0.05),
    Home: 0,
    End: 1
  }
  if (!(event.key in keySeek)) return
  event.preventDefault()
  emit('seek', keySeek[event.key])
}

const clampedProgress = computed(() => clampRatio(props.progress))
const activeRatio = computed(() => scrubRatio.value ?? clampedProgress.value)

function draw() {
  const canvas = canvasRef.value
  const ctx = canvas?.getContext('2d')
  if (canvas == null || ctx == null) return

  const measured = canvasSize.value
  const width = measured != null && measured.width > 0 ? measured.width : canvas.getBoundingClientRect().width
  const height = measured != null && measured.height > 0 ? measured.height : canvas.getBoundingClientRect().height
  if (width <= 0 || height <= 0) return

  const dpr = window.devicePixelRatio || 1
  const targetW = Math.round(width * dpr)
  const targetH = Math.round(height * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, width, height)

  buildWavePath(ctx, props.peaks, width, height)
  ctx.fillStyle = uiVariables.color.grey[500]
  ctx.fill()

  const played = activeRatio.value
  if (played > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, played * width, height)
    ctx.clip()
    buildWavePath(ctx, props.peaks, width, height)
    ctx.fillStyle = uiVariables.color.primary.main
    ctx.fill()
    ctx.restore()
  }

  ctx.restore()
}

watch(() => [canvasRef.value, canvasSize.value, props.peaks, activeRatio.value], draw, {
  immediate: true,
  flush: 'post'
})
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
    class="sound-waveform relative h-10 w-full flex items-center touch-none select-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-main"
    :class="disabled ? 'cursor-default' : scrubRatio != null ? 'cursor-grabbing' : 'cursor-pointer'"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerCancel"
    @click.stop
    @keydown="handleKeydown"
  >
    <canvas ref="canvasRef" class="h-full w-full block" aria-hidden="true" />
    <span
      v-if="activeRatio > 0"
      aria-hidden="true"
      class="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-primary-600"
      :style="{ left: `${activeRatio * 100}%` }"
    />
  </div>
</template>
