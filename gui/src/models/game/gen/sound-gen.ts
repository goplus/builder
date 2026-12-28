import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import { Disposable } from '@/utils/disposable'
import { unicodeSafeSlice } from '@/utils/utils'
import { SoundCategory, SpeechTone, SpeechVoice } from '@/apis/common'
import { SoundGenCategory, type SoundGenSettings } from '@/apis/aigc'
import { fromConfig, toConfig, type File, type Files } from '../../common/file'
import type { AssetMetadata } from '../common/asset'
import { Sound } from '../sound'
import { GenVersions, type StoredGenVersions } from './versions'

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

export type SoundGenVersion = {
  taskId: string
  settings: SoundSettingsState
  /** Index of the selected candidate, or `null` when none is selected. */
  soundIndex: number | null
}

export type SpeechGenVersion = {
  taskId: string
  settings: SpeechSettingsState
}

export type SoundGenInits = {
  id?: string
  mode?: SoundGenMode
  soundVersions?: GenVersions<SoundGenVersion>
  speechVersions?: GenVersions<SpeechGenVersion>
}

export type RawSoundGenConfig = {
  id?: string
  mode?: SoundGenMode
  soundVersionsSerialized?: StoredGenVersions<SoundGenVersion>
  speechVersionsSerialized?: StoredGenVersions<SpeechGenVersion>
}

/** Holds the configs of all sound generations as a list, since they have no unique name to be stored by. */
const soundGensConfigPath = 'assets/sound-gens/index.json'

export function derivePromptBaseName(prompt: string, defaultBaseName: string): string {
  const firstClause = prompt.trim().split(/[，。！？,.!?\n]/)[0]
  return unicodeSafeSlice(firstClause, 0, 18).trim() || defaultBaseName
}

export function toSoundGenSettings({ name, description, category, duration }: SoundSettingsState): SoundGenSettings {
  return { name: name.trim() || undefined, description: description.trim(), category, duration: duration ?? undefined }
}

class SoundSubGen<V extends { taskId: string }> {
  readonly id: string
  readonly versions: GenVersions<V>
  parent: SoundGen | null = null

  constructor(
    protected readonly parentId: string,
    private readonly mode: SoundGenMode,
    versions?: GenVersions<V>
  ) {
    this.id = `${parentId}:${mode}`
    this.versions = versions ?? new GenVersions()
  }

  setParent(parent: SoundGen | null) {
    this.parent = parent
  }

  /** Index of the currently selected version, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versions.index
  }
  get currentVersion() {
    return this.versions.current
  }
  get currentTaskId() {
    return this.versions.current?.taskId ?? null
  }
  pushVersion(version: V, replaceCurrent = false) {
    this.parent?.setMode(this.mode)
    this.versions.push(version, replaceCurrent)
  }
  previousVersion() {
    return this.versions.previous()
  }
}

/** Sub-generation of a `SoundGen` for sound effects and background music. */
export class SoundMusicGen extends SoundSubGen<SoundGenVersion> {
  constructor(parentId: string, versions?: GenVersions<SoundGenVersion>) {
    super(parentId, 'sound', versions)
  }

  /** Selects a candidate of the current version. */
  setSoundIndex(soundIndex: number | null) {
    this.versions.updateCurrent({ soundIndex })
  }

  /** Title derived from what the current version was generated with. */
  getTitle(defaultTitle: string) {
    const settings = this.versions.current?.settings
    return settings?.name || derivePromptBaseName(settings?.description ?? '', defaultTitle)
  }

  /** Creates a sound from a generated candidate of the current version. */
  finish(nameBase: string, file: File) {
    const settings = this.versions.current?.settings
    if (settings == null) throw new Error('sound not generated yet')
    const { description, category } = settings
    const assetMetadata: AssetMetadata =
      category === SoundGenCategory.Unspecified
        ? { description }
        : {
            description,
            extraSettings: {
              category: category === SoundGenCategory.Effect ? SoundCategory.Effect : SoundCategory.Music
            }
          }
    return Sound.create(nameBase, file, { id: this.parentId, assetMetadata })
  }
}

/** Sub-generation of a `SoundGen` for character voiceover synthesis. */
export class SpeechGen extends SoundSubGen<SpeechGenVersion> {
  constructor(parentId: string, versions?: GenVersions<SpeechGenVersion>) {
    super(parentId, 'speech', versions)
  }

  /** Title derived from what the current version was generated with. */
  getTitle(defaultTitle: string) {
    return derivePromptBaseName(this.versions.current?.settings.text ?? '', defaultTitle)
  }

  /** Creates a sound from the generated voiceover of the current version. */
  finish(nameBase: string, file: File) {
    const settings = this.versions.current?.settings
    if (settings == null) throw new Error('voiceover not generated yet')
    const { text, voice, speed, tone } = settings
    const assetMetadata: AssetMetadata = {
      description: text,
      extraSettings: { category: SoundCategory.Speech, voice, speed, ...(tone != null ? { tone } : {}) }
    }
    return Sound.create(nameBase, file, { id: this.parentId, assetMetadata })
  }
}

/** `SoundGen` holds persisted data for a sound generation, with separate sub-generations for each mode. */
export class SoundGen extends Disposable {
  id: string
  /** Mode of the latest submission. */
  mode: SoundGenMode
  readonly sound: SoundMusicGen
  readonly speech: SpeechGen

  constructor(inits: SoundGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.mode = inits.mode ?? 'sound'
    this.sound = new SoundMusicGen(this.id, inits.soundVersions)
    this.speech = new SpeechGen(this.id, inits.speechVersions)
    const reactiveThis = reactive(this) as this
    reactiveThis.sound.setParent(reactiveThis)
    reactiveThis.speech.setParent(reactiveThis)
    return reactiveThis
  }

  setMode(mode: SoundGenMode) {
    this.mode = mode
  }

  private export(): RawSoundGenConfig {
    return {
      id: this.id,
      mode: this.mode,
      soundVersionsSerialized: this.sound.versions.export((version) => version),
      speechVersionsSerialized: this.speech.versions.export((version) => version)
    }
  }

  private static load({ id, mode, soundVersionsSerialized, speechVersionsSerialized }: RawSoundGenConfig) {
    return new SoundGen({
      id,
      mode,
      soundVersions: GenVersions.load(soundVersionsSerialized, (version) => version),
      speechVersions: GenVersions.load(speechVersionsSerialized, (version) => version)
    })
  }

  static exportAll(gens: SoundGen[]): Files {
    if (gens.length === 0) return {}
    return {
      [soundGensConfigPath]: fromConfig(
        'index.json',
        gens.map((g) => g.export())
      )
    }
  }

  static async loadAll(files: Files) {
    const configFile = files[soundGensConfigPath]
    if (configFile == null) return []
    const configs = (await toConfig(configFile)) as RawSoundGenConfig[]
    return configs.map((config) => SoundGen.load(config))
  }
}
