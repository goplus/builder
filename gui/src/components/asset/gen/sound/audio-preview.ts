import { onBeforeUnmount, ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import { registerPlayer } from '@/utils/player-registry'

export type SoundPreviewPlayer<TKey> = {
  playing: ShallowRef<TKey | null>
  playingProgress: Ref<number>
  startPlayback: (blob: Blob, seconds: number, key: TKey) => Promise<void>
  stopPlayback: () => void
}

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const trimmed = prompt.trim()
  if (trimmed === '') return defaultBaseName
  const firstClause = trimmed.split(/[，。！？,.!?\n]/)[0].trim()
  const sanitized = firstClause.replace(/[\\/:*?"<>|]/g, '').trim()
  if (sanitized === '') return defaultBaseName
  return sanitized.length > 18 ? sanitized.slice(0, 18).trim() : sanitized
}

export function useSoundPreviewPlayer<TKey>(): SoundPreviewPlayer<TKey> {
  const playing = shallowRef<TKey | null>(null)
  const playingProgress = ref(0)

  let playbackAudio: HTMLAudioElement | null = null
  let playbackObjectUrl: string | null = null
  let playbackRafId: number | null = null
  const player = registerPlayer(stopPlayback)

  function stopRaf() {
    if (playbackRafId != null) {
      cancelAnimationFrame(playbackRafId)
      playbackRafId = null
    }
  }

  function startRaf(audio: HTMLAudioElement, totalSeconds: number) {
    stopRaf()
    const tick = () => {
      if (playbackAudio !== audio || audio.paused || audio.ended) return
      const denominator = totalSeconds > 0 ? totalSeconds : audio.duration || 1
      playingProgress.value = Math.max(0, Math.min(1, audio.currentTime / denominator))
      playbackRafId = requestAnimationFrame(tick)
    }
    playbackRafId = requestAnimationFrame(tick)
  }

  function stopPlayback() {
    stopRaf()
    if (playbackAudio != null) {
      playbackAudio.pause()
      playbackAudio.ontimeupdate = null
      playbackAudio.onended = null
      playbackAudio = null
    }
    if (playbackObjectUrl != null) {
      URL.revokeObjectURL(playbackObjectUrl)
      playbackObjectUrl = null
    }
    playing.value = null
    playingProgress.value = 0
    player.onStopped()
  }

  async function startPlayback(blob: Blob, seconds: number, key: TKey) {
    stopPlayback()
    player.onStart()

    const objectUrl = URL.createObjectURL(blob)
    const audio = new Audio(objectUrl)
    playbackAudio = audio
    playbackObjectUrl = objectUrl
    playing.value = key
    playingProgress.value = 0

    audio.onended = () => {
      if (playbackAudio === audio) stopPlayback()
    }

    try {
      await audio.play()
      if (playbackAudio !== audio) return
      startRaf(audio, seconds)
    } catch (error) {
      if (playbackAudio !== audio) return
      stopPlayback()
      throw error
    }
  }

  onBeforeUnmount(() => {
    stopPlayback()
  })

  return {
    playing,
    playingProgress,
    startPlayback,
    stopPlayback
  }
}
