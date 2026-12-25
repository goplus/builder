<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { formatDuration, getAudioContext, useAudioDuration } from '@/utils/audio'
import { useFileUrl } from '@/utils/file'
import { registerPlayer } from '@/utils/player-registry'
import { useAsyncComputed } from '@/utils/utils'
import type { File } from '@/models/common/file'
import { useUIVariables } from '@/components/ui'
import PlayControl from '@/components/editor/game/common/PlayControl.vue'
import { getWaveformData, WaveformDisplay } from '@/components/editor/game/stage/sound/waveform'
import GenLoading from '../common/GenLoading.vue'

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

const uiVariables = useUIVariables()
const [audioSrc, fileLoading] = useFileUrl(() => props.file)
const { duration } = useAudioDuration(() => audioSrc.value)
const isLoading = computed(() => props.loading || props.file == null || fileLoading.value)

const waveform = useAsyncComputed(async () => {
  const src = audioSrc.value
  if (src == null) return null
  const buffer = await (await fetch(src)).arrayBuffer()
  return getWaveformData(await getAudioContext().decodeAudioData(buffer))
})
const points = computed(() => waveform.value?.data ?? [])

const audioRef = ref<HTMLAudioElement | null>(null)
const playing = ref(false)
const progress = ref(0)
const player = registerPlayer(stop)

const timeLabel = computed(() => {
  if (duration.value == null) return ''
  return formatDuration(progress.value > 0 ? progress.value * duration.value : duration.value)
})

function handlePlay() {
  player.onStart()
  return audioRef.value!.play()
}

let rafId: number | null = null

function stopProgressUpdate() {
  if (rafId == null) return
  cancelAnimationFrame(rafId)
  rafId = null
}

function updateProgress() {
  rafId = null
  const audio = audioRef.value
  if (audio == null || audio.paused) return
  progress.value = audio.currentTime / audio.duration
  rafId = requestAnimationFrame(updateProgress)
}

function handlePlaying() {
  playing.value = true
  if (rafId == null) updateProgress()
}

function handlePause() {
  playing.value = false
  stopProgressUpdate()
}

function handleSeek(event: Event) {
  const ratio = Number((event.target as HTMLInputElement).value)
  audioRef.value!.currentTime = ratio * duration.value!
  progress.value = ratio
}

function stop() {
  stopProgressUpdate()
  const audio = audioRef.value
  if (audio != null) {
    audio.pause()
    audio.currentTime = 0
  }
  playing.value = false
  progress.value = 0
  player.onStopped()
}

watch(() => props.file, stop)
onBeforeUnmount(stop)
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
    :inert="disabled"
  >
    <template v-if="!isLoading">
      <audio ref="audioRef" :src="audioSrc!" @playing="handlePlaying" @pause="handlePause" @ended="stop" />

      <div class="h-9 w-9 flex-none transition-transform duration-100 active:scale-95">
        <PlayControl
          :class="{ 'opacity-60': disabled }"
          size="medium"
          :playing="playing ? { progress } : null"
          :progress-interval="0"
          :play-handler="handlePlay"
          @stop="stop"
        />
      </div>

      <div
        class="relative h-10 min-w-0 flex-1 rounded-sm outline-primary-main has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2"
      >
        <WaveformDisplay
          class="h-full w-full"
          :points="points"
          :scale="1"
          :draw-padding-right="waveform?.paddingRight"
        />
        <WaveformDisplay
          class="absolute inset-0 h-full w-full"
          :style="{ clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` }"
          :points="points"
          :scale="1"
          :draw-padding-right="waveform?.paddingRight"
          :color="uiVariables.color.primary.main"
        />
        <input
          v-radar="{ name: 'sound-waveform', desc: 'Click or drag to seek voiceover playback', attrs: { name } }"
          type="range"
          min="0"
          max="1"
          step="0.01"
          class="absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0 [&::-moz-range-thumb]:w-px [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none"
          :value="progress"
          :disabled="duration == null"
          @input="handleSeek"
        />
      </div>

      <span class="min-w-9 flex-none text-right text-xs text-hint-1 tabular-nums">{{ timeLabel }}</span>
    </template>

    <GenLoading :visible="isLoading" cover compact />
  </div>
</template>
