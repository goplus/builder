import { markRaw, reactive, toRaw } from 'vue'
import { Disposable } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import type { Lang } from '@/utils/i18n'
import { unicodeSafeSlice } from '@/utils/utils'
import {
  enrichSoundSettings,
  SoundGenCategory,
  SpeechTone,
  SpeechVoice,
  TaskType,
  type SoundGenSettings
} from '@/apis/aigc'
import { SoundCategory } from '@/apis/common'
import type { File } from '../../common/file'
import { createFileWithUniversalUrl } from '../../common/cloud'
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

export const defaultSpeechVoice = SpeechVoice.GentleFemale
export const defaultSpeechSpeed = 1

export type SoundSettingsState = {
  /** Suggested name produced by enrichment, or empty when not enriched. */
  name: string
  /** Prompt describing the sound effect or background music. */
  description: string
  /** Sound generation category (`Unspecified` means automatic detection). */
  category: SoundGenCategory
  /** Target duration in milliseconds, or `null` for automatic duration. */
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

export type SoundResultSnapshot = {
  baseName: string
  description: string
  category: SoundGenCategory
}

export type SpeechResultSnapshot = {
  text: string
  voice: SpeechVoice
}

export type SoundGenInits = {
  mode?: SoundGenMode
  soundSettings?: Partial<SoundSettingsState>
  speechSettings?: Partial<SpeechSettingsState>
}

export type FinishSoundOptions = {
  defaultSoundName: string
  defaultSpeechName: string
  voiceLabel: string
}

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const firstClause = prompt
    .trim()
    .split(/[，。！？,.!?\n]/)[0]
    .trim()
  const sanitized = firstClause.replace(/[\\/:*?"<>|]/g, '').trim()
  if (sanitized === '') return defaultBaseName
  return unicodeSafeSlice(sanitized, 0, 18).trim() || defaultBaseName
}

function isSupportedDuration(category: SoundGenCategory, duration: number): boolean {
  return soundDurationPresetsByCategory[category].includes(duration)
}

export class SoundGen extends Disposable {
  private soundEnrichPhase: Phase<SoundGenSettings>
  private soundEnrichController: AbortController | null = null
  private soundGenerateTask: Task<TaskType.GenerateSound> | null = null
  private soundGeneratePhase: Phase<File[]>
  private speechGenerateTask: Task<TaskType.GenerateSpeech> | null = null
  private speechGeneratePhase: Phase<File>

  mode: SoundGenMode
  soundSettings: SoundSettingsState
  soundIndex: number | null = null
  soundSnapshot: SoundResultSnapshot | null = null
  speechSettings: SpeechSettingsState
  speechSnapshot: SpeechResultSnapshot | null = null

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
      duration: null,
      ...inits.soundSettings
    }
    this.speechSettings = {
      text: '',
      voice: defaultSpeechVoice,
      speed: defaultSpeechSpeed,
      tone: null,
      ...inits.speechSettings
    }
    this.addDisposer(() => {
      this.soundEnrichController?.abort()
      this.soundEnrichController = null
    })
    return reactive(this) as this
  }

  setMode(mode: SoundGenMode) {
    this.mode = mode
  }

  /** Updates sound settings. Editing `description` directly clears stale enrichment metadata. */
  setSoundSettings(updates: Partial<SoundSettingsState>) {
    const descriptionChanged = updates.description != null && updates.description !== this.soundSettings.description
    if (descriptionChanged && updates.name == null) {
      this.abortSoundEnrich()
      this.soundEnrichPhase.reset()
      updates = { ...updates, name: '' }
    }
    const nextCategory = updates.category ?? this.soundSettings.category
    const nextDuration = updates.duration !== undefined ? updates.duration : this.soundSettings.duration
    if (nextDuration != null && !isSupportedDuration(nextCategory, nextDuration)) {
      updates = { ...updates, duration: null }
    }
    Object.assign(this.soundSettings, updates)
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
    return this.soundGeneratePhase.state.status === 'finished' ? this.soundGeneratePhase.state.result : []
  }

  get selectedSoundFile(): File | null {
    if (this.soundIndex == null) return null
    return this.soundFiles[this.soundIndex] ?? null
  }

  get speechFile(): File | null {
    return this.speechGeneratePhase.state.status === 'finished' ? this.speechGeneratePhase.state.result : null
  }

  get selectedFile(): File | null {
    return this.mode === 'speech' ? this.speechFile : this.selectedSoundFile
  }

  get hasActiveOutputs(): boolean {
    if (this.mode === 'speech') {
      return this.speechGeneratePhase.state.status === 'running' || this.speechFile != null
    }
    return this.soundGeneratePhase.state.status === 'running' || this.soundFiles.length > 0
  }

  get hasUnsavedWork(): boolean {
    return (
      this.soundEnrichPhase.state.status === 'running' ||
      this.soundGeneratePhase.state.status === 'running' ||
      this.speechGeneratePhase.state.status === 'running' ||
      this.soundFiles.length > 0 ||
      this.speechFile != null ||
      this.soundSettings.description.trim() !== '' ||
      this.speechSettings.text.trim() !== ''
    )
  }

  setSoundIndex(index: number | null) {
    if (index != null && this.soundFiles[index] == null) return
    this.soundIndex = index
  }

  async enrichSound(project: GameProject, lang: Lang) {
    const trimmed = this.soundSettings.description.trim()
    if (trimmed === '') return
    this.abortSoundEnrich()
    const controller = markRaw(new AbortController())
    this.soundEnrichController = controller

    const settings: SoundGenSettings = {
      description: trimmed,
      category: this.soundSettings.category
    }
    if (this.soundSettings.name.trim() !== '') settings.name = this.soundSettings.name.trim()
    if (this.soundSettings.duration != null) settings.duration = this.soundSettings.duration

    try {
      const enriched = await this.soundEnrichPhase.track(
        enrichSoundSettings(trimmed, settings, getProjectSettings(project), lang, controller.signal)
      )
      if (controller.signal.aborted || toRaw(this.soundEnrichController) !== controller) return
      const nextCategory = enriched.category ?? this.soundSettings.category
      const updates: Partial<SoundSettingsState> = {
        name: enriched.name ?? '',
        description: enriched.description,
        category: nextCategory
      }
      if (enriched.duration != null && isSupportedDuration(nextCategory, enriched.duration)) {
        updates.duration = enriched.duration
      }
      this.setSoundSettings(updates)
      return enriched
    } finally {
      if (toRaw(this.soundEnrichController) === controller) this.soundEnrichController = null
    }
  }

  async genSounds(defaultBaseName: string, count = soundCandidateCount) {
    const trimmed = this.soundSettings.description.trim()
    if (trimmed === '') return

    const prevFiles = this.soundGeneratePhase.state.status === 'finished' ? this.soundGeneratePhase.state.result : null
    const prevIndex = this.soundIndex
    const prevSnapshot = this.soundSnapshot

    this.soundIndex = null
    this.soundGenerateTask?.tryCancel()
    this.soundGenerateTask?.dispose()
    const task = new Task(TaskType.GenerateSound)
    this.soundGenerateTask = task
    this.addDisposable(task)

    const enrichedName = this.soundSettings.name.trim()
    const category = this.soundSettings.category
    const settings: SoundGenSettings = {
      description: trimmed,
      category
    }
    if (enrichedName !== '') settings.name = enrichedName
    if (this.soundSettings.duration != null) settings.duration = this.soundSettings.duration

    const nextSnapshot: SoundResultSnapshot = {
      baseName: enrichedName !== '' ? enrichedName : derivePromptBaseName(trimmed, defaultBaseName),
      description: trimmed,
      category
    }

    try {
      const files = await this.soundGeneratePhase.run(async (reporter) => {
        await task.start({ settings, n: count })
        const { audioUrls } = await task.untilCompleted(reporter)
        return audioUrls.map((url) => createFileWithUniversalUrl(url))
      })
      if (toRaw(this.soundGenerateTask) === toRaw(task)) {
        this.soundSnapshot = nextSnapshot
      }
      return files
    } catch (err) {
      // Preserve previously completed candidates when a regeneration attempt fails transiently.
      if (prevFiles != null && !(err instanceof Cancelled) && toRaw(this.soundGenerateTask) === toRaw(task)) {
        this.soundGeneratePhase.setResult(prevFiles)
        this.soundIndex = prevIndex
        this.soundSnapshot = prevSnapshot
      }
      throw err
    }
  }

  async genSpeech() {
    const trimmed = this.speechSettings.text.trim()
    if (trimmed === '') return

    const prevFile = this.speechGeneratePhase.state.status === 'finished' ? this.speechGeneratePhase.state.result : null
    const prevSnapshot = this.speechSnapshot

    this.speechGenerateTask?.tryCancel()
    this.speechGenerateTask?.dispose()
    const task = new Task(TaskType.GenerateSpeech)
    this.speechGenerateTask = task
    this.addDisposable(task)

    const voice = this.speechSettings.voice
    const settings = {
      category: 'speech' as const,
      text: trimmed,
      voice,
      speed: this.speechSettings.speed,
      ...(this.speechSettings.tone != null ? { tone: this.speechSettings.tone } : {})
    }
    const nextSnapshot: SpeechResultSnapshot = { text: trimmed, voice }

    try {
      const file = await this.speechGeneratePhase.run(async (reporter) => {
        await task.start({ settings })
        const { audioUrl } = await task.untilCompleted(reporter)
        return createFileWithUniversalUrl(audioUrl)
      })
      if (toRaw(this.speechGenerateTask) === toRaw(task)) {
        this.speechSnapshot = nextSnapshot
      }
      return file
    } catch (err) {
      // Preserve the previous voiceover track when a regeneration attempt fails transiently.
      if (prevFile != null && !(err instanceof Cancelled) && toRaw(this.speechGenerateTask) === toRaw(task)) {
        this.speechGeneratePhase.setResult(prevFile)
        this.speechSnapshot = prevSnapshot
      }
      throw err
    }
  }

  getSoundTakeName(index: number, defaultBaseName: string): string {
    const base =
      this.soundSnapshot != null && this.soundSnapshot.baseName !== ''
        ? this.soundSnapshot.baseName
        : derivePromptBaseName(this.soundSettings.description, defaultBaseName)
    return `${base} ${index + 1}`
  }

  getSpeechTitle(defaultBaseName: string): string {
    const source = this.speechSnapshot?.text ?? this.speechSettings.text
    return derivePromptBaseName(source, defaultBaseName)
  }

  async finish({ defaultSoundName, defaultSpeechName, voiceLabel }: FinishSoundOptions): Promise<Sound> {
    const file = this.selectedFile
    if (file == null) throw new Error('sound file expected')

    const nameBase =
      this.mode === 'speech'
        ? `${this.getSpeechTitle(defaultSpeechName)} ${voiceLabel}`
        : this.getSoundTakeName(this.soundIndex ?? 0, defaultSoundName)

    const assetMetadata = this.buildAssetMetadata()
    return Sound.create(nameBase, file, { assetMetadata })
  }

  clearSoundOutputs() {
    this.abortSoundEnrich()
    this.soundEnrichPhase.reset()
    this.cancelSoundTask()
    this.soundGeneratePhase.reset()
    this.soundIndex = null
    this.soundSnapshot = null
  }

  clearSpeechOutputs() {
    this.cancelSpeechTask()
    this.speechGeneratePhase.reset()
    this.speechSnapshot = null
  }

  /**
   * Cancel all ongoing generation and enrichment work.
   * Cancellation requests are best-effort and will not throw.
   */
  cancel() {
    this.abortSoundEnrich()
    const soundCancel = this.cancelSoundTask()
    const speechCancel = this.cancelSpeechTask()
    return Promise.all([soundCancel, speechCancel])
  }

  private abortSoundEnrich() {
    if (this.soundEnrichController == null) return
    this.soundEnrichController.abort(new Cancelled())
    this.soundEnrichController = null
  }

  private cancelSoundTask() {
    const task = this.soundGenerateTask
    if (this.soundGeneratePhase.state.status === 'running') this.soundGenerateTask = null
    task?.dispose()
    return task?.tryCancel()
  }

  private cancelSpeechTask() {
    const task = this.speechGenerateTask
    if (this.speechGeneratePhase.state.status === 'running') this.speechGenerateTask = null
    task?.dispose()
    return task?.tryCancel()
  }

  private buildAssetMetadata(): AssetMetadata {
    if (this.mode === 'speech') {
      return { description: this.speechSnapshot?.text ?? this.speechSettings.text }
    }
    const snapshot = this.soundSnapshot
    const category =
      snapshot?.category === SoundGenCategory.Effect
        ? SoundCategory.Effect
        : snapshot?.category === SoundGenCategory.Music
          ? SoundCategory.Music
          : null
    return {
      description: snapshot?.description ?? this.soundSettings.description,
      ...(category != null ? { extraSettings: { category } } : {})
    }
  }
}
