import { nanoid } from 'nanoid'
import { reactive } from 'vue'
import { Disposable } from '@/utils/disposable'
import type { Prettify } from '@/utils/types'
import { encodePathSegment } from '@/utils/path'
import type { BackdropSettings } from '@/apis/aigc'
import type { File, Files } from '../../common/file'
import { fromConfig, toConfig, listDirs } from '../../common/file'
import { validateBackdropName } from '../common/asset-name'
import type { Stage } from '../stage'
import { Backdrop } from '../backdrop'
import { saveReferenceImageFile } from './reference-image'
import { GenVersions, type StoredGenVersions } from './versions'

export type BackdropGenSettings = Omit<BackdropSettings, 'name' | 'referenceImageUrl'>

export type BackdropGenVersion = {
  taskId: string
  settings: BackdropGenSettings
  referenceImage: File | null
  /** Index of the selected candidate, or `null` when none is selected. */
  imageIndex: number | null
}

export type BackdropGenSubmitInput = {
  name: string
  settings: BackdropGenSettings
  referenceImage: File | null
}

export type BackdropGenInits = {
  id?: string
  name?: string
  versions?: GenVersions<BackdropGenVersion>
}

type StoredBackdropGenVersion = Omit<BackdropGenVersion, 'referenceImage'> & {
  referenceImagePath?: string
}

export type RawBackdropGenConfig = Prettify<
  Omit<BackdropGenInits, 'versions'> & {
    versionsSerialized?: StoredGenVersions<StoredBackdropGenVersion>
    /** Read only for migration from older saves, which held a single set of settings with its task. */
    settings?: BackdropSettings
    generateTaskSerialized?: { data?: { id: string } | null }
    referenceImagePath?: string
    imageIndex?: number
  }
>

export const backdropGenAssetPath = 'assets/backdrop-gens'
const backdropGenConfigFileName = 'index.json'

function assetsPathFor(name: string) {
  return `gen/assets/backdrops/${encodePathSegment(name)}`
}

/** `BackdropGen` holds persisted data for a backdrop generation. */
export class BackdropGen extends Disposable {
  id: string
  parent: Stage | null = null
  setParent(parent: Stage | null) {
    this.parent = parent
  }

  private versionHistory: GenVersions<BackdropGenVersion>

  constructor(inits: BackdropGenInits = {}) {
    super()
    this.id = inits.id ?? nanoid()
    this.name = inits.name ?? ''
    this.versionHistory = inits.versions ?? new GenVersions()
    const reactiveThis = reactive(this) as this
    this.addDisposer(() => {
      reactiveThis.setParent(null)
    })
    return reactiveThis
  }

  name: string
  setName(name: string) {
    if (name === this.name) return
    const err = validateBackdropName(name, this.parent)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.name = name
  }

  /** Index of the currently selected version, or `-1` when there are no versions. */
  get versionIndex() {
    return this.versionHistory.index
  }
  get currentVersion() {
    return this.versionHistory.current
  }
  get currentTaskId() {
    return this.versionHistory.current?.taskId ?? null
  }
  pushVersion(version: BackdropGenVersion, replaceCurrent = false) {
    this.versionHistory.push(version, replaceCurrent)
  }
  previousVersion() {
    return this.versionHistory.previous()
  }

  /** Selects a candidate of the current version. */
  setImageIndex(imageIndex: number | null) {
    this.versionHistory.updateCurrent({ imageIndex })
  }

  /** Creates a backdrop from a candidate image of the current version. */
  async finish(image: File) {
    const settings = this.currentVersion?.settings
    if (settings == null) throw new Error('backdrop not generated yet')
    const { description, category, artStyle, perspective } = settings
    return Backdrop.create(this.name, image, {
      id: this.id,
      assetMetadata: { description, extraSettings: { category, artStyle, perspective } }
    })
  }

  export(): Files {
    const files: Files = {}
    const config: RawBackdropGenConfig = {
      id: this.id,
      name: this.name,
      versionsSerialized: this.versionHistory.export(({ referenceImage, ...version }, i) => ({
        ...version,
        referenceImagePath:
          referenceImage == null
            ? undefined
            : saveReferenceImageFile(files, `${assetsPathFor(this.name)}/versions/${i}`, referenceImage)
      }))
    }
    files[`${backdropGenAssetPath}/${encodePathSegment(this.name)}/${backdropGenConfigFileName}`] = fromConfig(
      backdropGenConfigFileName,
      config
    )
    return files
  }

  static async loadAll(files: Files) {
    const dirs = listDirs(files, backdropGenAssetPath)
    return Promise.all(dirs.map((dir) => BackdropGen.load(dir, files)))
  }

  static async load(dir: string, files: Files) {
    const configFile = files[`${backdropGenAssetPath}/${dir}/${backdropGenConfigFileName}`]
    if (configFile == null) throw new Error(`config file not found for backdrop gen ${dir}`)
    const config = (await toConfig(configFile)) as RawBackdropGenConfig
    const name = config.name ?? config.settings?.name
    if (name == null) throw new Error('name expected in backdrop gen config')
    return new BackdropGen({
      id: config.id,
      name,
      versions: GenVersions.load(
        config.versionsSerialized ?? migrateToVersions(config),
        ({ referenceImagePath, ...version }) => ({
          ...version,
          referenceImage: referenceImagePath == null ? null : files[referenceImagePath] ?? null
        })
      )
    })
  }
}

function migrateToVersions({
  settings,
  generateTaskSerialized,
  referenceImagePath,
  imageIndex
}: RawBackdropGenConfig): StoredGenVersions<StoredBackdropGenVersion> | null {
  const taskId = generateTaskSerialized?.data?.id
  if (settings == null || taskId == null) return null
  const { name: _, referenceImageUrl: __, ...versionSettings } = settings
  return { items: [{ taskId, settings: versionSettings, referenceImagePath, imageIndex: imageIndex ?? null }] }
}
