<script lang="ts">
const WAVEFORM_SAMPLE_RATE = 24000
const WAVEFORM_POINT_COUNT = 80

const FALLBACK_PEAKS = Array.from({ length: WAVEFORM_POINT_COUNT }, (_, i) => {
  const envelope = Math.sin((i / (WAVEFORM_POINT_COUNT - 1)) * Math.PI)
  const detail = Math.sin(i * 0.35) * 0.25 + Math.cos(i * 0.19) * 0.2 + 0.55
  return Math.max(0.06, Math.min(0.92, envelope * detail))
})

function extractWaveformPeaks(audioBuffer: AudioBuffer, pointCount = WAVEFORM_POINT_COUNT): number[] {
  const channel = audioBuffer.getChannelData(0)
  if (channel.length === 0 || pointCount <= 0) return []
  const samplesPerPoint = Math.max(1, Math.floor(channel.length / pointCount))
  const raw = new Array<number>(pointCount)
  let maxVal = 0
  for (let i = 0; i < pointCount; i++) {
    const start = i * samplesPerPoint
    const end = i === pointCount - 1 ? channel.length : Math.min(channel.length, start + samplesPerPoint)
    let sumSq = 0
    for (let j = start; j < end; j++) {
      const v = channel[j]
      sumSq += v * v
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start))
    raw[i] = rms
    if (rms > maxVal) maxVal = rms
  }
  if (maxVal <= 1e-6) return raw.map(() => 0.06)
  // Smooth adjacent envelope points lightly so the quadratic curve renders organically.
  const normalized = raw.map((v) => Math.pow(v / maxVal, 0.7))
  return normalized.map((val, i) => {
    const prev = i > 0 ? normalized[i - 1] : val
    const next = i < normalized.length - 1 ? normalized[i + 1] : val
    return Math.max(0.04, Math.min(1, prev * 0.2 + val * 0.6 + next * 0.2))
  })
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { formatDuration, useAudioDuration } from '@/utils/audio'
import { useFileUrl } from '@/utils/file'
import { registerPlayer } from '@/utils/player-registry'
import type { File } from '@/models/common/file'
import PlayControl from '@/components/editor/game/common/PlayControl.vue'
import GenLoading from '../common/GenLoading.vue'
import SoundWaveform from './SoundWaveform.vue'

const props = withDefaults(
  defineProps<{
    name: string
    file?: File | null
    loading?: boolean
    disabled?: boolean
  }>(),
  {
    file: null,
    loading: false,
    disabled: false
  }
)

const [audioSrc, fileLoading] = useFileUrl(() => props.file)
const { duration: metadataDuration } = useAudioDuration(() => audioSrc.value)

const decodedPeaks = shallowRef<number[] | null>(null)
const decodedDuration = ref<number | null>(null)
const playing = ref(false)
const progress = ref(0)

let audioEl: HTMLAudioElement | null = null
let rafId: number | null = null
const player = registerPlayer(stopPlayback)

const isLoading = computed(() => props.loading || props.file == null || fileLoading.value)
const canInteract = computed(() => !isLoading.value && !props.disabled && audioSrc.value != null)
const playingState = computed(() => (playing.value ? { progress: progress.value } : null))
const peaks = computed(() =>
  decodedPeaks.value != null && decodedPeaks.value.length > 0 ? decodedPeaks.value : FALLBACK_PEAKS
)
const durationSeconds = computed(() => decodedDuration.value ?? metadataDuration.value ?? 0)

const durationLabel = computed(() => {
  if (durationSeconds.value <= 0) return ''
  if (playing.value || progress.value > 0) {
    return formatDuration(progress.value * durationSeconds.value)
  }
  return formatDuration(durationSeconds.value)
})

function stopRaf() {
  if (rafId != null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
}

function startRaf(audio: HTMLAudioElement) {
  stopRaf()
  const tick = () => {
    if (audioEl !== audio || audio.paused || audio.ended) return
    const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSeconds.value
    if (total > 0) {
      progress.value = Math.max(0, Math.min(1, audio.currentTime / total))
    }
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

function stopPlayback() {
  stopRaf()
  if (audioEl != null) {
    audioEl.pause()
    audioEl.onended = null
    audioEl.onerror = null
    audioEl = null
  }
  playing.value = false
  progress.value = 0
  player.onStopped()
}

async function handlePlay() {
  const src = audioSrc.value
  if (!canInteract.value || src == null) return

  const startRatio = progress.value >= 0.99 ? 0 : progress.value
  stopPlayback()
  player.onStart()

  const audio = new Audio(src)
  audioEl = audio
  playing.value = true
  progress.value = startRatio

  audio.onended = () => {
    if (audioEl === audio) stopPlayback()
  }
  audio.onerror = () => {
    if (audioEl === audio) stopPlayback()
  }

  try {
    if (startRatio > 0 && durationSeconds.value > 0) {
      audio.currentTime = startRatio * durationSeconds.value
    }
    await audio.play()
    if (audioEl !== audio) return
    if (startRatio > 0) {
      const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationSeconds.value
      const target = startRatio * total
      if (Number.isFinite(target) && Math.abs(audio.currentTime - target) > 0.1) {
        audio.currentTime = target
      }
    }
    startRaf(audio)
  } catch (error) {
    if (audioEl !== audio) return
    stopPlayback()
    throw error
  }
}

function handleSeek(ratio: number) {
  if (!canInteract.value) return
  const clamped = Math.max(0, Math.min(1, ratio))
  if (playing.value && audioEl != null) {
    const total = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : durationSeconds.value
    if (total > 0) {
      audioEl.currentTime = clamped * total
    }
  }
  progress.value = clamped
}

watch(
  () => props.file,
  (file, _prev, onCleanup) => {
    stopPlayback()
    decodedPeaks.value = null
    decodedDuration.value = null
    if (file == null || typeof OfflineAudioContext === 'undefined') return

    const controller = new AbortController()
    let active = true
    onCleanup(() => {
      active = false
      controller.abort()
    })

    void (async () => {
      try {
        const buffer = await file.arrayBuffer(controller.signal)
        if (!active) return
        const decoder = new OfflineAudioContext(1, 1, WAVEFORM_SAMPLE_RATE)
        // Copy the cached ArrayBuffer because `decodeAudioData` detaches its input buffer.
        const audioBuffer = await decoder.decodeAudioData(buffer.slice(0))
        if (!active) return
        if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration > 0) {
          decodedDuration.value = audioBuffer.duration
        }
        const extracted = extractWaveformPeaks(audioBuffer)
        if (extracted.length > 0) {
          decodedPeaks.value = extracted
        }
      } catch {
        // Keep fallback waveform silhouette and metadata duration when decoding fails.
      }
    })()
  },
  { immediate: true }
)

onBeforeUnmount(stopPlayback)
</script>

<template>
  <div
    v-radar="{
      name: 'speech-result-track',
      desc: isLoading ? 'Voiceover audio is being synthesized' : 'Generated voiceover audio track',
      attrs: { name }
    }"
    class="speech-result-card relative h-16 w-full flex items-center gap-3.5 rounded-lg bg-grey-300 px-3.5"
    :class="{ 'overflow-hidden': isLoading }"
  >
    <template v-if="!isLoading">
      <div class="h-9 w-9 flex-none transition-transform duration-100 active:scale-95">
        <PlayControl
          :class="{ 'opacity-60': disabled }"
          size="medium"
          :playing="playingState"
          :progress-interval="0"
          :play-handler="handlePlay"
          @stop="stopPlayback"
        />
      </div>

      <SoundWaveform
        class="min-w-0 flex-1"
        :peaks="peaks"
        :progress="progress"
        :duration="durationSeconds"
        :playing="playing"
        :disabled="!canInteract"
        :label="name"
        @seek="handleSeek"
      />

      <span class="min-w-9 flex-none text-right text-xs text-hint-1 tabular-nums">
        {{ durationLabel }}
      </span>
    </template>

    <GenLoading :visible="isLoading" cover compact />
  </div>
</template>
