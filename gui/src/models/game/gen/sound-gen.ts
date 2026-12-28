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

export type SoundGenSubmitInput =
  | { mode: 'sound'; settings: SoundSettingsState }
  | { mode: 'speech'; settings: SpeechSettingsState }

export type SoundGenVersion = SoundGenSubmitInput & {
  taskId: string
  /** Index of the selected candidate, or `null` when none is selected. A voiceover has a single one, always selected. */
  soundIndex: number | null
}

export type SoundGenInits = {
  id?: string
  versions?: GenVersions<SoundGenVersion>
}

export type RawSoundGenConfig = {
  id: string
  versionsSerialized: StoredGenVersions<SoundGenVersion>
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

/** `SoundGen` holds persisted data for a sound generation. */
export class SoundGen extends Disposable {
  id: string

  constructor(inits: SoundGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.versions = inits.versions ?? new GenVersions()
    return reactive(this) as this
  }

  readonly versions: GenVersions<SoundGenVersion>
  /** Mode it was submitted with, or `null` before that. */
  get mode() {
    return this.versions.current?.mode ?? null
  }
  /** Index of the currently selected version, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versions.index
  }
  get currentTaskId() {
    return this.versions.current?.taskId ?? null
  }
  previousVersion() {
    return this.versions.previous()
  }

  /** Selects a candidate of the current version. */
  setSoundIndex(soundIndex: number | null) {
    this.versions.updateCurrent({ soundIndex })
  }

  /** Title derived from what the current version was generated with. */
  getTitle(defaultTitle: string) {
    const version = this.versions.current
    if (version == null) return defaultTitle
    if (version.mode === 'speech') return derivePromptBaseName(version.settings.text, defaultTitle)
    return version.settings.name || derivePromptBaseName(version.settings.description, defaultTitle)
  }

  /** Creates a sound from a generated file of the current version. */
  async finish(nameBase: string, file: File) {
    return Sound.create(nameBase, file, { id: this.id, assetMetadata: this.buildAssetMetadata() })
  }

  private buildAssetMetadata(): AssetMetadata {
    const version = this.versions.current
    if (version == null) throw new Error('sound not generated yet')
    if (version.mode === 'speech') {
      const { text, voice, speed, tone } = version.settings
      return {
        description: text,
        extraSettings: { category: SoundCategory.Speech, voice, speed, ...(tone != null ? { tone } : {}) }
      }
    }
    const { description, category } = version.settings
    if (category === SoundGenCategory.Unspecified) return { description }
    return {
      description,
      extraSettings: { category: category === SoundGenCategory.Effect ? SoundCategory.Effect : SoundCategory.Music }
    }
  }

  private export(): RawSoundGenConfig {
    return { id: this.id, versionsSerialized: this.versions.export((version) => version) }
  }

  private static load({ id, versionsSerialized }: RawSoundGenConfig) {
    return new SoundGen({ id, versions: GenVersions.load(versionsSerialized, (version) => version) })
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
