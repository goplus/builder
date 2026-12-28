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

export type SoundGenSubmitInput =
  | { mode: 'sound'; settings: SoundSettingsState }
  | { mode: 'speech'; settings: SpeechSettingsState }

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
  return { name: name || undefined, description, category, duration: duration ?? undefined }
}

/** `SoundGen` holds persisted data for a sound generation, with separate versions for each mode. */
export class SoundGen extends Disposable {
  id: string

  constructor(inits: SoundGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.mode = inits.mode ?? 'sound'
    this.soundVersions = inits.soundVersions ?? new GenVersions()
    this.speechVersions = inits.speechVersions ?? new GenVersions()
    return reactive(this) as this
  }

  /** Mode of the results on view. */
  mode: SoundGenMode
  setMode(mode: SoundGenMode) {
    this.mode = mode
  }

  readonly soundVersions: GenVersions<SoundGenVersion>
  readonly speechVersions: GenVersions<SpeechGenVersion>

  /** Versions of the current mode. */
  private get versions() {
    return this.mode === 'speech' ? this.speechVersions : this.soundVersions
  }
  /** Index of the selected version in the current mode, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versions.index
  }
  get currentTaskId() {
    return this.versions.current?.taskId ?? null
  }
  previousVersion() {
    return this.versions.previous()
  }

  /** Selects a candidate of the current sound version. */
  setSoundIndex(soundIndex: number | null) {
    this.soundVersions.updateCurrent({ soundIndex })
  }

  /** Title derived from what the current version was generated with. */
  getTitle(defaultTitle: string) {
    if (this.mode === 'speech')
      return derivePromptBaseName(this.speechVersions.current?.settings.text ?? '', defaultTitle)
    const settings = this.soundVersions.current?.settings
    return settings?.name || derivePromptBaseName(settings?.description ?? '', defaultTitle)
  }

  /** Creates a sound from a generated file of the current version. */
  async finish(nameBase: string, file: File) {
    return Sound.create(nameBase, file, { id: this.id, assetMetadata: this.buildAssetMetadata() })
  }

  private buildAssetMetadata(): AssetMetadata {
    if (this.mode === 'speech') {
      const settings = this.speechVersions.current?.settings
      if (settings == null) throw new Error('voiceover not generated yet')
      const { text, voice, speed, tone } = settings
      return {
        description: text,
        extraSettings: { category: SoundCategory.Speech, voice, speed, ...(tone != null ? { tone } : {}) }
      }
    }
    const settings = this.soundVersions.current?.settings
    if (settings == null) throw new Error('sound not generated yet')
    const { description, category } = settings
    if (category === SoundGenCategory.Unspecified) return { description }
    return {
      description,
      extraSettings: { category: category === SoundGenCategory.Effect ? SoundCategory.Effect : SoundCategory.Music }
    }
  }

  private export(): RawSoundGenConfig {
    return {
      id: this.id,
      mode: this.mode,
      soundVersionsSerialized: this.soundVersions.export((version) => version),
      speechVersionsSerialized: this.speechVersions.export((version) => version)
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
