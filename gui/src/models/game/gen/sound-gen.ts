import { reactive } from 'vue'
import { Disposable } from '@/utils/disposable'
import type { Lang } from '@/utils/i18n'
import { unicodeSafeSlice } from '@/utils/utils'
import { SoundCategory, SpeechTone, SpeechVoice } from '@/apis/common'
import type { SoundAssetExtraSettings } from '@/apis/asset'
import {
  enrichSoundSettings,
  SoundGenCategory,
  TaskType,
  type SoundGenSettings,
  type SpeechSettings
} from '@/apis/aigc'
import type { File } from '../../common/file'
import { createFileWithUniversalUrl } from '../../common/cloud/file'
import type { AssetMetadata } from '../common/asset'
import type { GameProject } from '../project'
import { Sound } from '../sound'
import { getProjectSettings, Phase, Task } from './common'

export type SoundGenMode = 'sound' | 'speech'

export const soundCandidateCount = 4

export const soundDurationPresetsByCategory: Record<SoundGenCategory, number[]> = {
  [SoundGenCategory.Unspecified]: [2000, 5000, 15000, 30000],
  [SoundGenCategory.Effect]: [2000, 5000, 10000],
  [SoundGenCategory.Music]: [10000, 20000, 30000]
}

/**
 * Duration applied when none is chosen, `null` for automatic. Music has no automatic duration: without a target
 * length the model produces clips too long to finish within the backend's request timeout.
 */
export const defaultSoundDurationByCategory: Record<SoundGenCategory, number | null> = {
  [SoundGenCategory.Unspecified]: null,
  [SoundGenCategory.Effect]: null,
  [SoundGenCategory.Music]: 20000
}

// Input limits are intentionally stricter than the backend's 1000. Descriptions keep headroom for enrichment,
// which writes its result back into the input, while speech text is meant to be a line of game dialogue.
export const maxSoundDescriptionLength = 500
export const maxSpeechTextLength = 300

export type SoundSettingsState = {
  /** Name suggested by enrichment, empty once `description` is edited by hand. */
  name: string
  /** Prompt describing the sound effect or background music. */
  description: string
  /** Sound generation category (`Unspecified` means automatic detection). */
  category: SoundGenCategory
  /** Target duration preset in milliseconds (see `soundDurationPresetsByCategory`), or `null` where automatic is offered. */
  duration: number | null
}

export type SpeechSettingsState = {
  /** Dialogue text to synthesize. */
  text: string
  /** Voice actor identifier. */
  voice: SpeechVoice
  /** Speech speed multiplier. */
  speed: number
  /** Emotional tone, or `null` for automatic tone. */
  tone: SpeechTone | null
}

export type SoundGenInits = {
  mode?: SoundGenMode
  soundSettings?: Partial<SoundSettingsState>
  speechSettings?: Partial<SpeechSettingsState>
}

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const firstClause = prompt.trim().split(/[，。！？,.!?\n]/)[0]
  return unicodeSafeSlice(firstClause, 0, 18).trim() || defaultBaseName
}

function nearestDurationPreset(category: SoundGenCategory, duration: number): number {
  return soundDurationPresetsByCategory[category].reduce((best, preset) =>
    Math.abs(preset - duration) < Math.abs(best - duration) ? preset : best
  )
}

export class SoundGen extends Disposable {
  private soundEnrichPhase: Phase<SoundGenSettings>
  private soundGenerateTask: Task<TaskType.GenerateSound> | null = null
  private soundGeneratePhase: Phase<File[]>
  private speechGenerateTask: Task<TaskType.GenerateSpeech> | null = null
  private speechGeneratePhase: Phase<File>

  mode: SoundGenMode
  soundSettings: SoundSettingsState
  soundIndex: number | null = null
  /** Settings the current sound candidates were generated with. */
  soundSnapshot: SoundGenSettings | null = null
  speechSettings: SpeechSettingsState
  /** Settings the current voiceover was generated with. */
  speechSnapshot: SpeechSettings | null = null

  constructor(inits: SoundGenInits = {}) {
    super()
    this.mode = inits.mode ?? 'sound'
    this.soundEnrichPhase = new Phase({ en: 'enrich sound settings', zh: '丰富声音细节' })
    this.soundGeneratePhase = new Phase({ en: 'generate sounds', zh: '生成声音' })
    this.speechGeneratePhase = new Phase({ en: 'generate voiceover', zh: '生成角色配音' })
    this.soundSettings = {
      name: '',
      description: '',
      category: SoundGenCategory.Unspecified,
      duration: null
    }
    this.setSoundSettings(inits.soundSettings ?? {})
    this.speechSettings = {
      text: '',
      voice: SpeechVoice.GentleFemale,
      speed: 1,
      tone: null,
      ...inits.speechSettings
    }
    return reactive(this) as this
  }

  setMode(mode: SoundGenMode) {
    this.mode = mode
  }

  setSoundSettings(updates: Partial<SoundSettingsState>) {
    // An enriched name belongs to the description it came with.
    if (updates.description != null && updates.name == null) updates = { ...updates, name: '' }
    Object.assign(this.soundSettings, updates)
    const { category, duration } = this.soundSettings
    if (duration == null || !soundDurationPresetsByCategory[category].includes(duration)) {
      this.soundSettings.duration = defaultSoundDurationByCategory[category]
    }
  }

  setSpeechSettings(updates: Partial<SpeechSettingsState>) {
    Object.assign(this.speechSettings, updates)
  }

  get soundEnrichState() {
    return this.soundEnrichPhase.state
  }

  get soundGenState() {
    return this.soundGeneratePhase.state
  }

  get speechGenState() {
    return this.speechGeneratePhase.state
  }

  get soundFiles(): File[] {
    return this.soundGeneratePhase.state.result ?? []
  }

  get speechFile(): File | null {
    return this.speechGeneratePhase.state.result ?? null
  }

  get selectedFile(): File | null {
    if (this.mode === 'speech') return this.speechFile
    return this.soundIndex == null ? null : this.soundFiles[this.soundIndex]
  }

  setSoundIndex(index: number | null) {
    this.soundIndex = index
  }

  private buildSoundSettings(): SoundGenSettings {
    const { name, description, category, duration } = this.soundSettings
    return {
      name: name.trim() || undefined,
      description: description.trim(),
      category,
      duration: duration ?? undefined
    }
  }

  async enrichSound(project: GameProject, lang: Lang) {
    const settings = this.buildSoundSettings()
    if (settings.description === '') return
    const enriched = await this.soundEnrichPhase.track(
      enrichSoundSettings(settings.description, settings, getProjectSettings(project), lang)
    )
    const category = enriched.category ?? this.soundSettings.category
    this.setSoundSettings({
      name: enriched.name ?? '',
      description: enriched.description,
      category,
      // Enrichment may return any duration within the category's range, while the UI offers presets only.
      ...(enriched.duration != null ? { duration: nearestDurationPreset(category, enriched.duration) } : {})
    })
  }

  async genSounds() {
    const settings = this.buildSoundSettings()
    const prevFiles = this.soundGeneratePhase.state.result
    const prevIndex = this.soundIndex
    this.soundIndex = null
    this.soundGenerateTask?.tryCancel()
    this.soundGenerateTask?.dispose()
    const task = new Task(TaskType.GenerateSound)
    this.addDisposable(task)
    this.soundGenerateTask = task
    try {
      const files = await this.soundGeneratePhase.run(async (reporter) => {
        await task.start({ settings, n: soundCandidateCount })
        const { audioUrls } = await task.untilCompleted(reporter)
        return audioUrls.map((url) => createFileWithUniversalUrl(url))
      })
      this.soundSnapshot = settings
      return files
    } catch (err) {
      // A failed regeneration keeps the previous candidates.
      if (prevFiles != null) {
        this.soundGeneratePhase.setResult(prevFiles)
        this.soundIndex = prevIndex
      }
      throw err
    }
  }

  async genSpeech() {
    const { text, voice, speed, tone } = this.speechSettings
    const settings: SpeechSettings = {
      category: SoundCategory.Speech,
      text: text.trim(),
      voice,
      speed,
      tone: tone ?? undefined
    }
    const prevFile = this.speechGeneratePhase.state.result
    this.speechGenerateTask?.tryCancel()
    this.speechGenerateTask?.dispose()
    const task = new Task(TaskType.GenerateSpeech)
    this.addDisposable(task)
    this.speechGenerateTask = task
    try {
      const file = await this.speechGeneratePhase.run(async (reporter) => {
        await task.start({ settings })
        const { audioUrl } = await task.untilCompleted(reporter)
        return createFileWithUniversalUrl(audioUrl)
      })
      this.speechSnapshot = settings
      return file
    } catch (err) {
      // A failed regeneration keeps the previous voiceover.
      if (prevFile != null) this.speechGeneratePhase.setResult(prevFile)
      throw err
    }
  }

  getSoundTitle(defaultBaseName: string): string {
    const snapshot = this.soundSnapshot
    return (
      snapshot?.name ?? derivePromptBaseName(snapshot?.description ?? this.soundSettings.description, defaultBaseName)
    )
  }

  getSpeechTitle(defaultBaseName: string): string {
    return derivePromptBaseName(this.speechSnapshot?.text ?? this.speechSettings.text, defaultBaseName)
  }

  async finish(nameBase: string): Promise<Sound> {
    const file = this.selectedFile
    if (file == null) throw new Error('sound file expected')
    return Sound.create(nameBase, file, { assetMetadata: this.buildAssetMetadata() })
  }

  /** Cancels running generation. Best-effort, never throws. */
  cancel() {
    return Promise.all([this.soundGenerateTask?.tryCancel(), this.speechGenerateTask?.tryCancel()])
  }

  private buildAssetMetadata(): AssetMetadata {
    if (this.mode === 'speech') {
      const snapshot = this.speechSnapshot
      const extraSettings: SoundAssetExtraSettings = { category: SoundCategory.Speech }
      if (snapshot?.voice != null) extraSettings.voice = snapshot.voice
      if (snapshot?.speed != null) extraSettings.speed = snapshot.speed
      if (snapshot?.tone != null) extraSettings.tone = snapshot.tone
      return {
        description: snapshot?.text,
        extraSettings
      }
    }
    const snapshot = this.soundSnapshot
    const category =
      snapshot?.category === SoundGenCategory.Effect
        ? SoundCategory.Effect
        : snapshot?.category === SoundGenCategory.Music
          ? SoundCategory.Music
          : null
    return {
      description: snapshot?.description,
      ...(category != null ? { extraSettings: { category } } : {})
    }
  }
}
