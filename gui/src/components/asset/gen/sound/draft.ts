import { reactive } from 'vue'
import { useWatchResult } from '@/utils/utils'
import { SpeechVoice } from '@/apis/common'
import { SoundGenCategory, type SoundGenSettings } from '@/apis/aigc'
import {
  defaultSoundDurationByCategory,
  soundDurationPresetsByCategory,
  type SoundMusicGen,
  type SoundSettingsState,
  type SpeechGen,
  type SpeechSettingsState
} from '@/models/game/gen/sound-gen'

/** Form input for sound generation, kept out of the model until it is submitted. */
export type SoundDraft = SoundSettingsState & {
  enriched: boolean
}

export function makeSoundDraft(gen: SoundMusicGen): SoundDraft {
  const settings = gen.versions.current?.settings
  return reactive({
    name: '',
    description: '',
    category: SoundGenCategory.Unspecified,
    duration: null,
    ...settings,
    enriched: settings != null
  })
}

export function updateSoundDraft(draft: SoundDraft, updates: Partial<SoundDraft>) {
  // An enriched name belongs to the description it came with.
  if (updates.description != null && updates.name == null) updates = { ...updates, name: '' }
  Object.assign(draft, updates)
  const { category, duration } = draft
  if (duration == null || !soundDurationPresetsByCategory[category].includes(duration)) {
    draft.duration = defaultSoundDurationByCategory[category]
  }
}

function nearestDurationPreset(category: SoundGenCategory, duration: number): number {
  return soundDurationPresetsByCategory[category].reduce((best, preset) =>
    Math.abs(preset - duration) < Math.abs(best - duration) ? preset : best
  )
}

export function applyEnrichedSoundSettings(draft: SoundDraft, enriched: SoundGenSettings) {
  const category = enriched.category ?? draft.category
  updateSoundDraft(draft, {
    name: enriched.name ?? '',
    description: enriched.description,
    category,
    // Enrichment may return any duration within the category's range, while the UI offers presets only.
    ...(enriched.duration != null ? { duration: nearestDurationPreset(category, enriched.duration) } : {}),
    enriched: true
  })
}

/** Returns the sound draft, which starts over from the current sound version whenever that changes. */
export function useSoundDraft(getGen: () => SoundMusicGen) {
  return useWatchResult(
    () => [getGen().id, getGen().currentTaskId] as const,
    () => makeSoundDraft(getGen())
  )
}

/** Returns the voiceover draft, which starts over from the current voiceover version whenever that changes. */
export function useSpeechDraft(getGen: () => SpeechGen) {
  return useWatchResult(
    () => [getGen().id, getGen().currentTaskId] as const,
    () =>
      reactive<SpeechSettingsState>({
        text: '',
        voice: SpeechVoice.GentleFemale,
        speed: 1,
        tone: null,
        ...getGen().versions.current?.settings
      })
  )
}
