import { reactive } from 'vue'
import { extname, join, resolve } from '@/utils/path'
import { adaptAudio } from '@/utils/spx'
import { Disposable } from '@/utils/disposable'
import { File, type Files, listDirs, fromConfig } from '../common/file'
import { ConfigFile, readConfig, writeConfig, mediaPath, editorId, rememberId, addFiles } from '../common/source'
import { getSoundName, validateSoundName } from './common/asset-name'
import type { AssetMetadata } from './common/asset'
import type { GameProject } from './project'
import { nanoid } from 'nanoid'

export type SoundInits = {
  id?: string
  rate?: number
  sampleCount?: number
  assetMetadata?: AssetMetadata
  /** Additional config not recognized by builder */
  extraConfig?: object
}

export type RawSoundConfig = Omit<SoundInits, 'id' | 'assetMetadata' | 'extraConfig'> & {
  builder_id?: string
  builder_assetMetadata?: AssetMetadata
  path?: string
}

export const soundAssetPath = 'assets/sounds'
export const soundConfigFileName = 'index.json'

export type SoundExportLoadOptions = {
  includeId?: boolean
  includeAssetMetadata?: boolean
}

export class Sound extends Disposable {
  id: string

  _project: GameProject | null = null
  setProject(project: GameProject | null) {
    this._project = project
  }

  name: string
  setName(name: string) {
    const err = validateSoundName(name, this._project)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.name = name
  }

  file: File
  setFile(file: File) {
    this.file = file
  }

  rate: number
  setRate(rate: number) {
    this.rate = rate
  }

  sampleCount: number
  setSampleCount(sampleCount: number) {
    this.sampleCount = sampleCount
  }

  assetMetadata: AssetMetadata | null
  setAssetMetadata(metadata: AssetMetadata | null) {
    this.assetMetadata = metadata
  }

  extraConfig: object
  setExtraConfig(extraConfig: object) {
    this.extraConfig = extraConfig
  }

  constructor(name: string, file: File, inits?: SoundInits) {
    super()
    this.name = name
    this.file = file
    this.rate = inits?.rate ?? 0
    this.sampleCount = inits?.sampleCount ?? 0
    this.id = inits?.id ?? nanoid()
    this.assetMetadata = inits?.assetMetadata ?? null
    this.extraConfig = inits?.extraConfig ?? {}
    return reactive(this) as this
  }

  /**
   * Create instance with default inits
   * NOTE: the "default" means default behavior for builder, not the default behavior of spx
   */
  static async create(nameBase: string, file: File, inits?: SoundInits) {
    const adaptedFile = await adaptAudio(file)
    return new Sound(getSoundName(null, nameBase), adaptedFile, inits)
  }

  private source: ConfigFile<RawSoundConfig> | null = null

  static async load(
    name: string,
    files: Files,
    { includeId = true, includeAssetMetadata = true }: SoundExportLoadOptions = {}
  ) {
    const pathPrefix = join(soundAssetPath, name)
    const configFile = files[join(pathPrefix, soundConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawSoundConfig>(configFile)
    const { builder_id: id, builder_assetMetadata: metadata, path, rate, sampleCount, ...extraConfig } = source.config
    if (path == null) throw new Error(`path expected for sound ${name}`)
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for sound ${name} not found`)
    const sound = new Sound(name, file, {
      id: includeId ? id ?? editorId(configFile) : undefined,
      rate,
      sampleCount,
      assetMetadata: includeAssetMetadata ? metadata : undefined,
      extraConfig
    })
    if (includeId && includeAssetMetadata) sound.source = source.bind(sound.buildConfig(path, true, true))
    return sound
  }

  clone(preserveId = false) {
    return new Sound(this.name, this.file, {
      id: preserveId ? this.id : undefined,
      rate: this.rate,
      sampleCount: this.sampleCount,
      assetMetadata: this.assetMetadata ?? undefined,
      extraConfig: this.extraConfig
    })
  }

  static async loadAll(files: Files, options?: SoundExportLoadOptions) {
    const soundNames = listDirs(files, soundAssetPath)
    const sounds = (
      await Promise.all(
        soundNames.map(async (soundName) => {
          const sound = await Sound.load(soundName, files, options)
          if (sound == null) console.warn('failed to load sound:', soundName)
          return sound
        })
      )
    ).filter((s) => !!s) as Sound[]
    return sounds
  }

  private buildConfig(filename: string, includeId: boolean, includeAssetMetadata: boolean) {
    const config: RawSoundConfig = {
      rate: this.rate,
      sampleCount: this.sampleCount,
      path: filename,
      ...this.extraConfig
    }
    if (includeId) config.builder_id = this.id
    if (includeAssetMetadata && this.assetMetadata != null) config.builder_assetMetadata = this.assetMetadata
    return config
  }

  export({
    includeId = true,
    includeAssetMetadata = true,
    preserveSource = true,
    requireId = false
  }: SoundExportLoadOptions & { preserveSource?: boolean; requireId?: boolean } = {}): Files {
    const source = preserveSource && includeId && includeAssetMetadata ? this.source : null
    const filename = mediaPath(source?.original.path, 'sound' + extname(this.file.name))
    const config = this.buildConfig(filename, includeId, includeAssetMetadata)
    const assetPath = join(soundAssetPath, this.name)
    const file = preserveSource
      ? writeConfig(soundConfigFileName, config, source, requireId ? this.id : undefined)
      : fromConfig(soundConfigFileName, config)
    return addFiles(
      { [join(assetPath, soundConfigFileName)]: rememberId(file, this.id) },
      { [resolve(assetPath, filename)]: this.file }
    )
  }
}
