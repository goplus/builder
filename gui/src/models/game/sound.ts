import { nanoid } from 'nanoid'
import { reactive } from 'vue'

import { extname, join, resolve } from '@/utils/path'
import { adaptAudio } from '@/utils/spx'
import { Disposable } from '@/utils/disposable'
import { File, type Files, listDirs } from '../common/file'
import { FS, type IFS, FSScope, type FileEntry, mediaFile, fixedFile, replaceMedia } from '../common/fs'
import { ConfigFile, readConfig, writeConfig, editorId, rememberId } from '../common/source'
import { getSoundName, validateSoundName } from './common/asset-name'
import type { AssetMetadata } from './common/asset'
import type { GameProject } from './project'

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

type SoundLoadOptions = {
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
    this.scope.rename(name)
    this.name = name
  }

  private readonly media: FileEntry
  readonly scope: FSScope
  get file(): File {
    return this.media.file!
  }

  mount(fs: IFS) {
    this.scope.moveTo(fs.cd(join(soundAssetPath, this.name)))
  }
  setFile(file: File) {
    replaceMedia(this.media, file)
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

  constructor(fs: IFS, name: string, file: File, inits?: SoundInits, original?: string, asset = false) {
    super()
    this.name = name
    this.rate = inits?.rate ?? 0
    this.sampleCount = inits?.sampleCount ?? 0
    this.id = inits?.id ?? nanoid()
    this.assetMetadata = inits?.assetMetadata ?? null
    this.extraConfig = inits?.extraConfig ?? {}
    this.scope = new FSScope(fs.cd(join(soundAssetPath, name)))
    const model = reactive(this) as this
    fixedFile(this.scope, soundConfigFileName, () => model.configFile(asset), original != null)
    this.media = mediaFile(this.scope, file, 'sound' + extname(file.name), original)
    this.addDisposer(() => this.scope.dispose())
    return model
  }

  /**
   * Create instance with default inits
   * NOTE: the "default" means default behavior for builder, not the default behavior of spx
   */
  static async create(nameBase: string, file: File, inits?: SoundInits) {
    const adaptedFile = await adaptAudio(file)
    return new Sound(new FS(), getSoundName(null, nameBase), adaptedFile, inits)
  }

  private source: ConfigFile<RawSoundConfig> | null = null

  static async load(
    name: string,
    files: Files,
    { includeId = true, includeAssetMetadata = true }: SoundLoadOptions = {},
    fs: IFS = FS.fromFiles(files)
  ) {
    const pathPrefix = join(soundAssetPath, name)
    const configFile = files[join(pathPrefix, soundConfigFileName)]
    if (configFile == null) return null
    const source = await readConfig<RawSoundConfig>(configFile)
    const { builder_id: id, builder_assetMetadata: metadata, path, rate, sampleCount, ...extraConfig } = source.config
    if (path == null) throw new Error(`path expected for sound ${name}`)
    const file = files[resolve(pathPrefix, path)]
    if (file == null) throw new Error(`file ${path} for sound ${name} not found`)
    const sound = new Sound(
      fs,
      name,
      file,
      {
        id: includeId ? id ?? editorId(configFile) : undefined,
        rate,
        sampleCount,
        assetMetadata: includeAssetMetadata ? metadata : undefined,
        extraConfig
      },
      path
    )
    if (includeId && includeAssetMetadata) sound.source = source.bind(sound.buildConfig())
    return sound
  }

  /** Asset copies omit the editor ID and library metadata from their configuration. */
  clone(preserveId = false, fs: IFS = new FS(), asset = false) {
    return new Sound(
      fs,
      this.name,
      this.file,
      {
        id: preserveId ? this.id : undefined,
        rate: this.rate,
        sampleCount: this.sampleCount,
        assetMetadata: this.assetMetadata ?? undefined,
        extraConfig: this.extraConfig
      },
      undefined,
      asset
    )
  }

  static async loadAll(files: Files, options?: SoundLoadOptions, fs: IFS = FS.fromFiles(files)) {
    const soundNames = listDirs(files, soundAssetPath)
    const sounds = (
      await Promise.all(
        soundNames.map(async (soundName) => {
          const sound = await Sound.load(soundName, files, options, fs)
          if (sound == null) console.warn('failed to load sound:', soundName)
          return sound
        })
      )
    ).filter((s) => !!s) as Sound[]
    return sounds
  }

  private buildConfig(asset = false) {
    const config: RawSoundConfig = {
      ...this.extraConfig,
      rate: this.rate,
      sampleCount: this.sampleCount,
      path: this.media.path
    }
    if (!asset) {
      config.builder_id = this.id
      if (this.assetMetadata != null) config.builder_assetMetadata = this.assetMetadata
    }
    return config
  }

  private configFile(asset: boolean) {
    const requiredId = this._project?.requiresOrderId('sound') ? this.id : undefined
    const file = writeConfig(soundConfigFileName, this.buildConfig(asset), this.source, requiredId)
    return asset ? file : rememberId(file, this.id)
  }
}
