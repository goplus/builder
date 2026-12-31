<script setup lang="ts">
import { ref } from 'vue'
import { getImgDrawingCtx } from '@/utils/canvas'
import { File } from '@/models/common/file'
import type { Costume } from '@/models/game/costume'
import { UIImg } from '../ui'

const props = defineProps<{
  placeholderImg?: string | null
}>()
const emit = defineEmits<{ cycle: [] }>()

type Frame = {
  /** The image to draw */
  img: HTMLImageElement
  /** The size to draw the image */
  size: {
    width: number
    height: number
  }
  /** The offset of the pivot point from the image top-left corner */
  pivot: {
    x: number
    y: number
  }
}

const canvasRef = ref<HTMLCanvasElement>()

async function loadImg(file: File, signal: AbortSignal) {
  const url = await file.url((f) => signal.addEventListener('abort', f))
  const img = new Image()
  img.src = url
  await img.decode().catch((e) => {
    // Sometimes `decode` fails, while the image is still able to be displayed
    console.warn('Failed to decode image', url, e)
  })
  return img
}

async function loadFrame(costume: Costume, signal: AbortSignal): Promise<Frame> {
  const [img, size] = await Promise.all([loadImg(costume.img, signal), costume.getSize()])
  const pivot = costume.pivot
  return { img, pivot, size }
}

async function loadFrames(costumes: Costume[], signal: AbortSignal) {
  return Promise.all(costumes.map((costume) => loadFrame(costume, signal)))
}

const drawingOptionsRef = ref({
  /** The scale factor for drawing */
  scale: 1,
  /** The x offset of the pivot point from the canvas left-top corner */
  offsetX: 0,
  /** The y offset of the pivot point from the canvas left-top corner */
  offsetY: 0
})

function adjustDrawingOptions(canvas: HTMLCanvasElement, firstFrame: Frame) {
  const fSize = firstFrame.size
  const scale = Math.min(canvas.width / fSize.width, canvas.height / fSize.height)
  drawingOptionsRef.value = {
    scale,
    offsetX: (canvas.width - fSize.width * scale) / 2 + firstFrame.pivot.x * scale,
    offsetY: (canvas.height - fSize.height * scale) / 2 + firstFrame.pivot.y * scale
  }
}

function drawFrame(canvas: HTMLCanvasElement, frame: Frame) {
  const ctx = getImgDrawingCtx(canvas)
  const { scale, offsetX, offsetY } = drawingOptionsRef.value
  const x = offsetX - frame.pivot.x * scale
  const y = offsetY - frame.pivot.y * scale
  const width = frame.size.width * scale
  const height = frame.size.height * scale
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(frame.img, x, y, width, height)
}

function playFrames(frames: Frame[], duration: number, signal: AbortSignal) {
  const canvas = canvasRef.value
  if (canvas == null) return
  if (frames.length === 0) return
  const interval = (duration * 1000) / frames.length
  let currIdx = 0
  const resize = () => {
    const dpr = window.devicePixelRatio
    canvas.width = Math.floor(canvas.clientWidth * dpr)
    canvas.height = Math.floor(canvas.clientHeight * dpr)
    adjustDrawingOptions(canvas, frames[0])
    drawFrame(canvas, frames[currIdx])
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  signal.addEventListener('abort', () => observer.disconnect())
  const timer = setInterval(() => {
    currIdx = (currIdx + 1) % frames.length
    drawFrame(canvas, frames[currIdx])
    if (currIdx === 0) emit('cycle')
  }, interval)
  signal.addEventListener('abort', () => clearInterval(timer))
}

type Loaded = {
  frames: Frame[]
  duration: number
}

const loadedRef = ref<Loaded | null>(null)

async function load(costumes: Costume[], duration: number, signal: AbortSignal) {
  const frames = await loadFrames(costumes, signal)
  signal.throwIfAborted()
  loadedRef.value = { frames, duration }
}

async function play(signal: AbortSignal) {
  if (loadedRef.value == null) throw new Error('not loaded yet')
  const { frames, duration } = loadedRef.value!
  playFrames(frames, duration, signal)
}

defineExpose({ load, play })
</script>

<template>
  <div class="relative">
    <canvas ref="canvasRef" class="absolute w-full h-full"></canvas>
    <UIImg
      v-show="props.placeholderImg != null && loadedRef == null"
      class="absolute w-full h-full"
      :src="props.placeholderImg ?? null"
      loading
    />
  </div>
</template>
