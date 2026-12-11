import { reactive, watch } from 'vue'
import { Disposable } from '@/utils/disposable'
import type { I18n } from '@/utils/i18n'
import { encodePathSegment, extname, validatePathSegment } from '@/utils/path'
import type { AnimationSettings, CostumeSettings } from '@/apis/aigc'
import type { File, Files } from '../../common/file'
import type { GameProject } from '../project'
import type { Sprite, State } from '../sprite'
import type { SpriteResourceOwner } from './common'
import { AnimationGen, type FramesConfig, type RawAnimationGenConfig } from './animation-gen'
import { CostumeGen, type RawCostumeGenConfig } from './costume-gen'
import {
  exportReferenceImageSelection,
  loadReferenceImageSelection,
  type ReferenceImageSelection,
  type StoredReferenceImageSelection
} from './reference-image'

type Gen = CostumeGen | AnimationGen

type Version =
  | {
      type: 'costume'
      settings: Omit<CostumeSettings, 'name'>
      referenceImageSelection: ReferenceImageSelection
      image: File
    }
  | {
      type: 'animation'
      settings: Omit<AnimationSettings, 'name'>
      referenceImageSelection: ReferenceImageSelection
      video: File
      framesConfig: FramesConfig | null
    }

type StoredVersion =
  | {
      type: 'costume'
      settings: Omit<CostumeSettings, 'name'>
      reference: StoredReferenceImageSelection
      imagePath: string
    }
  | {
      type: 'animation'
      settings: Omit<AnimationSettings, 'name'>
      reference: StoredReferenceImageSelection
      videoPath: string
      framesConfig: FramesConfig | null
    }

type StoredCurrent =
  | { type: 'costume'; config: RawCostumeGenConfig }
  | { type: 'animation'; config: RawAnimationGenConfig }

export type StoredSpriteResourceGen = {
  spriteId: string
  suggested: boolean
  boundStates: State[]
  current: StoredCurrent
  versions: StoredVersion[]
  index: number
}

function assetsPathFor(id: string) {
  return `gen/sprite-resources/${encodePathSegment(id)}`
}

function exportVersion(version: Version, basePath: string, files: Files): StoredVersion {
  const reference = exportReferenceImageSelection(version.referenceImageSelection, files, basePath)
  if (version.type === 'costume') {
    const imagePath = `${basePath}/image${extname(version.image.name)}`
    files[imagePath] = version.image
    return { type: 'costume', settings: version.settings, reference, imagePath }
  }
  const videoPath = `${basePath}/video${extname(version.video.name)}`
  files[videoPath] = version.video
  return {
    type: 'animation',
    settings: version.settings,
    reference,
    videoPath,
    framesConfig: version.framesConfig
  }
}

function loadVersion(stored: StoredVersion, expectedType: StoredCurrent['type'], files: Files): Version {
  if (stored == null || stored.type !== expectedType) {
    throw new Error(`version type mismatch: expected ${expectedType}`)
  }
  if (stored.settings == null || typeof stored.settings !== 'object') {
    throw new Error('version settings expected')
  }
  const referenceImageSelection = loadReferenceImageSelection(stored.reference, null, files)
  if (stored.type === 'costume') {
    const image = files[stored.imagePath]
    if (image == null) throw new Error(`version image ${stored.imagePath} not found`)
    return { type: 'costume', settings: stored.settings, referenceImageSelection, image }
  }
  const video = files[stored.videoPath]
  if (video == null) throw new Error(`version video ${stored.videoPath} not found`)
  return {
    type: 'animation',
    settings: stored.settings,
    referenceImageSelection,
    video,
    framesConfig: stored.framesConfig ?? null
  }
}

/** Generation and selectable versions for one pending resource of a sprite. */
export class SpriteResourceGen extends Disposable {
  /** ID of the sprite this generation belongs to. */
  readonly spriteId: string
  /** Completed generation snapshots available for version switching, ordered oldest to newest. */
  versions: Version[] = []
  /** Index of the currently selected version in `versions`, or `-1` when there are no versions. */
  index = -1

  constructor(
    /** Active generation model backing the current view and settings form. */
    readonly gen: Gen,
    /** Whether this generation was auto-suggested after sprite creation. */
    readonly suggested = false,
    /** Sprite animation states to bind automatically when an animation generation finishes. */
    readonly boundStates: State[] = []
  ) {
    super()
    this.spriteId = gen.sprite.id
    this.addDisposable(gen)
    const reactiveThis = reactive(this) as this
    reactiveThis.observe()
    return reactiveThis
  }

  /** Stable identifier used for storage paths, routing, and undo/redo selection continuity. */
  get id() {
    return this.gen.id
  }

  /** Whether any enrichment, generation, or finishing work is currently running. */
  get busy() {
    const gen = this.gen
    return (
      (gen instanceof CostumeGen ? gen.generateState : gen.generateVideoState).status === 'running' ||
      gen.enrichState.status === 'running' ||
      gen.finishState.status === 'running'
    )
  }

  /** Whether the active generation currently has a previewable image or video. */
  get hasMedia() {
    return this.gen instanceof CostumeGen ? this.gen.image != null : this.gen.video != null
  }

  /** Reference costume recorded on the currently selected version, used for pivot alignment when finishing. */
  get versionReferenceCostume() {
    const selection = this.versions[this.index]?.referenceImageSelection
    return selection?.type === 'costume'
      ? this.gen.sprite.costumes.find((c) => c.id === selection.costumeId) ?? null
      : null
  }

  private observe() {
    const { gen } = this
    this.addDisposer(
      watch(
        () => {
          if (gen instanceof CostumeGen) return gen.generateState.status === 'finished' ? gen.image : null
          return gen.generateVideoState.status === 'finished' ? gen.video : null
        },
        (media) => {
          const selected = this.versions[this.index]
          const selectedMedia = selected == null ? null : selected.type === 'costume' ? selected.image : selected.video
          if (media == null || media === selectedMedia) return
          const referenceImageSelection = gen.referenceImageSelection
          if (gen instanceof CostumeGen) {
            const { name: _, ...settings } = gen.settings
            this.versions.push({ type: 'costume', settings, referenceImageSelection, image: media })
          } else {
            const { name: _, ...settings } = gen.settings
            this.versions.push({
              type: 'animation',
              settings,
              referenceImageSelection,
              video: media,
              framesConfig: gen.framesConfig == null ? null : { ...gen.framesConfig }
            })
          }
          this.index = this.versions.length - 1
        },
        { flush: 'sync' }
      )
    )
    if (gen instanceof AnimationGen) {
      this.addDisposer(
        watch(
          () => gen.framesConfig,
          (config) => {
            const version = this.versions[this.index]
            if (gen.video == null || version?.type !== 'animation') return
            version.framesConfig = config == null ? null : { ...config }
            if (gen.result != null) gen.resetFinishState()
          },
          { flush: 'sync' }
        )
      )
    }
  }

  /** Moves to the previous version, or restores the current version after a failed regeneration. */
  previousVersion() {
    this.select(this.hasMedia ? this.index - 1 : this.index)
  }

  /** Moves to the next generated version when available. */
  nextVersion() {
    this.select(this.index + 1)
  }

  /** Selects an existing version by index. */
  select(index: number) {
    const version = this.versions[index]
    if (this.busy || version == null) return
    this.index = index
    this.applyVersion(version, true)
  }

  private applyVersion(version: Version, withMedia: boolean) {
    if (this.gen instanceof CostumeGen && version.type === 'costume') {
      this.gen.applySnapshot({
        settings: version.settings,
        referenceImageSelection: version.referenceImageSelection,
        image: withMedia ? version.image : null
      })
    } else if (this.gen instanceof AnimationGen && version.type === 'animation') {
      this.gen.applySnapshot({
        settings: version.settings,
        referenceImageSelection: version.referenceImageSelection,
        video: withMedia ? version.video : null,
        framesConfig: withMedia ? version.framesConfig : null
      })
    }
  }

  /** Discards all generated versions and resets to the initial input of the first version. */
  discard() {
    const initial = this.versions[0]
    if (this.busy || initial == null) return
    this.index = -1
    this.applyVersion(initial, false)
    this.versions.splice(0)
  }

  /** Serializes the generation state and all version snapshots into config and project files. */
  export(): [StoredSpriteResourceGen, Files] {
    const basePath = assetsPathFor(this.id)
    const [config, files] = this.gen.export(basePath, { includeFinishResult: false })
    const current: StoredCurrent =
      this.gen instanceof CostumeGen
        ? { type: 'costume', config: config as RawCostumeGenConfig }
        : { type: 'animation', config: config as RawAnimationGenConfig }
    const versions = this.versions.map((version, i) => exportVersion(version, `${basePath}/versions/${i}`, files))
    return [
      {
        spriteId: this.spriteId,
        suggested: this.suggested,
        boundStates: this.boundStates,
        current,
        versions,
        index: this.index
      },
      files
    ]
  }

  /** Restores a `SpriteResourceGen` instance from stored config and files. */
  static load(
    i18n: I18n,
    owner: Sprite | SpriteResourceOwner,
    project: GameProject,
    stored: StoredSpriteResourceGen,
    files: Files
  ) {
    const id = stored.current?.config?.id
    if (typeof id !== 'string' || id === '' || validatePathSegment(id) != null) {
      throw new Error('valid id expected in sprite resource gen config')
    }
    const basePath = assetsPathFor(id)
    let gen: Gen
    if (stored.current.type === 'costume') {
      gen = CostumeGen.load(i18n, owner, project, stored.current.config, files, basePath)
    } else if (stored.current.type === 'animation') {
      gen = AnimationGen.load(i18n, owner, project, stored.current.config, files, basePath)
    } else {
      throw new Error(`invalid current generation in sprite resource gen ${id}`)
    }
    const versions = Array.isArray(stored.versions)
      ? stored.versions.map((version) => loadVersion(version, stored.current.type, files))
      : []
    const item = new SpriteResourceGen(
      gen,
      Boolean(stored.suggested),
      Array.isArray(stored.boundStates) ? stored.boundStates : []
    )
    item.versions.push(...versions)
    const storedIndex =
      typeof stored.index === 'number' && Number.isFinite(stored.index) ? Math.trunc(stored.index) : -1
    item.index = item.versions.length === 0 ? -1 : Math.min(Math.max(storedIndex, 0), item.versions.length - 1)
    return item
  }
}
