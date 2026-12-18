<script lang="ts">
const FALLBACK_PEAKS = Array.from({ length: 80 }, (_, i) => {
  const envelope = Math.sin((i / 79) * Math.PI)
  const detail = Math.sin(i * 0.35) * 0.25 + Math.cos(i * 0.19) * 0.2 + 0.55
  return Math.max(0.06, Math.min(0.92, envelope * detail))
})
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { formatDuration } from '@/utils/audio'
import PlayControl from '@/components/editor/game/common/PlayControl.vue'
import SoundDotLoading from './SoundDotLoading.vue'
import SoundWaveform from './SoundWaveform.vue'
import type { SoundSample } from './audio'

const props = withDefaults(
  defineProps<{
    name: string
    sample: SoundSample | null
    playing?: boolean
    /** Normalized playback progress in range `[0, 1]`. */
    progress?: number
    disabled?: boolean
    play: () => Promise<void>
  }>(),
  {
    playing: false,
    progress: 0,
    disabled: false
  }
)

const emit = defineEmits<{
  stop: []
  seek: [ratio: number]
}>()

const isReady = computed(() => props.sample != null)
const canInteract = computed(() => isReady.value && !props.disabled)
const playingState = computed(() => (props.playing ? { progress: props.progress } : null))
const peaks = computed(() =>
  props.sample?.peaks != null && props.sample.peaks.length > 0 ? props.sample.peaks : FALLBACK_PEAKS
)

const durationLabel = computed(() => {
  if (props.sample == null) return ''
  if (props.playing || props.progress > 0) {
    return formatDuration(props.progress * props.sample.seconds)
  }
  return formatDuration(props.sample.seconds)
})

async function handlePlay() {
  if (!canInteract.value) return
  await props.play()
}
</script>

<template>
  <!-- Keep overflow visible once ready so SoundWaveform's floating scrub-time pill can render above the track. -->
  <div
    v-radar="{
      name: 'speech-result-track',
      desc: isReady ? 'Generated voiceover audio track' : 'Voiceover audio is being synthesized',
      attrs: { name }
    }"
    class="speech-result-card relative h-16 w-full flex items-center gap-3.5 rounded-lg bg-grey-300 px-3.5"
    :class="{ 'overflow-hidden': !isReady }"
  >
    <template v-if="sample != null">
      <div class="h-9 w-9 flex-none transition-transform duration-100 active:scale-95">
        <PlayControl
          :class="{ 'opacity-60': disabled }"
          size="medium"
          :playing="playingState"
          :progress-interval="0"
          :play-handler="handlePlay"
          @stop="emit('stop')"
        />
      </div>

      <SoundWaveform
        class="min-w-0 flex-1"
        :peaks="peaks"
        :progress="progress"
        :duration="sample.seconds"
        :playing="playing"
        :disabled="!canInteract"
        :label="name"
        @seek="emit('seek', $event)"
      />

      <span class="min-w-9 flex-none text-right text-xs text-hint-1 tabular-nums">
        {{ durationLabel }}
      </span>
    </template>

    <SoundDotLoading :visible="!isReady" />
  </div>
</template>
