/**
 * @file class Project
 * @desc Object-model definition for Project
 */

import { debounce, isEqual } from 'lodash'
import { computed, reactive, watch, type ComputedRef, toRaw, toValue, effectScope } from 'vue'

import { join } from '@/utils/path'
import { Disposable, getCleanupSignal, withTimeout } from '@/utils/disposable'
import Mutex from '@/utils/mutex'
import { Cancelled, capture } from '@/utils/exception'
import { getSpxProjectKnowledge } from '@/utils/spx'
import { getStringLengthInCodePoints, unicodeSafeSlice } from '@/utils/utils'
import { ProjectType, Visibility, type ProjectExtraSettings } from '@/apis/project'
import { generateProjectDescription } from '@/apis/aigc'
import { ConfigFile, readConfig, writeConfig, addFiles, supportingFiles, rememberId } from '../common/source'
import { type Files, File, toText, fromConfig, getImageSize } from '../common/file'
import { assign } from '../common'
import { ensureValidSpriteName, ensureValidSoundName } from './common/asset-name'
import { hashFiles } from '../common/hash'
import { defaultMapSize, Stage, type RawStageConfig } from './stage'
import { DumbTilemap as Tilemap } from './tilemap'
import { Sprite } from './sprite'
import { SpriteGen } from './gen/sprite-gen'
import { Sound } from './sound'
import { createBasicChineseFontFamily, FontFamily } from './font'
import type { RawWidgetConfig } from './widget'
import type { Metadata, IProject, PartialMetadata, ProjectSerialized } from '@/models/project'

/**
 * A Project loaded from cloud.
 * TODO: better organization & type derivation
 */
export type CloudProject = GameProject & Metadata

const projectConfigFileName = 'index.json'
const assetsDir = 'assets'
export const projectConfigFilePath = join(assetsDir, projectConfigFileName)

const aiDescriptionMaxContentLength = 150_000 // Keep in sync with maxContentLength in spx-backend/internal/controller/aidescription.go
const aiDescriptionTruncationNotice = '\n[TRUNCATED]\n'
const aiDescriptionTruncationNoticeLength = getStringLengthInCodePoints(aiDescriptionTruncationNotice)
const mainFileMaxLength = 60_000
const spriteFileMaxLength = 20_000
const projectConfigMaxLength = 15_000
const spriteConfigMaxLength = 5_000

// The maximum time to wait for screenshot taking before giving up, in milliseconds
const screenshotTimeout = 3000

type RawRunConfig = {
  width?: number
  height?: number
}

type RawAudioAttenuationConfig = {
  audioAttenuation?: number
  audioMaxDistance?: number
}

type RawCameraConfig = {
  /** Name of sprite to follow. Empty string means no following. */
  on: string
}

type ZorderItem = string | RawWidgetConfig

export type RawProjectConfig = RawStageConfig &
  RawAudioAttenuationConfig & {
    zorder?: ZorderItem[]
    run?: RawRunConfig
    camera?: RawCameraConfig
    /**
     * Map path relative to assets: a legacy JSON file or a directory containing tilemap.json and optional decorator.json.
     */
    tilemapPath?: string
    /**
     * Sprite order info, used by Builder to determine the order of sprites.
     * `builderSpriteOrder` is [builder-only data](https://github.com/goplus/builder/issues/714#issuecomment-2274863055), whose name should be prefixed with `builder_` as a convention.
     */
    builder_spriteOrder?: string[]
    /**
     * Sound order info, used by Builder to determine the order of sounds.
     * `builderSoundOrder` is [builder-only data](https://github.com/goplus/builder/issues/714#issuecomment-2274863055), whose name should be prefixed with `builder_` as a convention.
     */
    builder_soundOrder?: string[]
    /**
     * Maximum FPS for the project.
     */
    maxFPS?: number
    fontPreferences?: string[]
  }

export type ScreenshotTaker = (
  /** File name without extention */
  name: string,
  /** Signal for aborting the operation */
  signal?: AbortSignal
) => Promise<File>

export type ViewportSize = {
  width: number
  height: number
}

const defaultViewportSize: ViewportSize = defaultMapSize
const maxAudioAttenuationViewportScale = 1.6 // The maximum scaling factor for the viewport
const disabledAudioAttenuationFlag = 0

export class GameProject extends Disposable implements IProject {
  id?: string
  createdAt?: string
  updatedAt?: string
  owner?: string
  remixedFrom?: string | null
  name?: string
  readonly type = ProjectType.Game
  displayName = ''
  revision = 0
  visibility?: Visibility
  description?: string
  instructions?: string
  /**
   * Thumbnail image file.
   * It may not be synced with game content when project is under editing. See details in https://github.com/goplus/builder/issues/1807 .
   */
  thumbnail?: File | null
  extraSettings?: ProjectExtraSettings
  viewCount?: number
  likeCount?: number
  releaseCount?: number
  remixCount?: number
  maxFPS?: number
  private customKey: string | null = null

  stage: Stage
  tilemap?: Tilemap | null
  sprites: Sprite[]
  /** Ongoing sprite generations in this project. */
  spriteGens: SpriteGen[]
  // Sounds are kept at the project level (not in Stage) because sprite animations
  // reference sounds by ID, and `removeSound` must clean up those cross-sprite references.
  sounds: Sound[]
  zorder: string[]
  fonts: FontFamily[]
  fontPreferences: string[]

  /**
   * Identifies the project to features that keep data for it, such as the `runstate` entries of its runs.
   * It is `project:<id>` unless set with `setKey`, and null when neither gives one.
   */
  get key() {
    return this.customKey ?? (this.id ? `project:${this.id}` : null)
  }

  setKey(key: string | null) {
    this.customKey = key
  }

  setThumbnail(thumbnail: File | null) {
    this.thumbnail = thumbnail
  }

  setFontPreferences(fontPreferences: string[]) {
    this.fontPreferences = [...fontPreferences]
  }

  addFont(font: FontFamily) {
    if (this.fonts.some((item) => item.name === font.name)) throw new Error(`font ${font.name} already exists`)
    this.fonts.push(font)
  }

  private aiDescription: string | null
  private aiDescriptionHash: string | null

  removeSprite(id: string) {
    const idx = this.sprites.findIndex((s) => s.id === id)
    if (idx < 0) throw new Error(`sprite ${id} not found`)
    const [sprite] = this.sprites.splice(idx, 1)
    this.zorder = this.zorder.filter((v) => v !== sprite.id)
    if (this.cameraFollowSpriteId === sprite.id) this.cameraFollowSpriteId = null
    sprite.dispose()
  }
  private prepareAddSprite(sprite: Sprite, preserve: boolean) {
    if (!preserve) {
      const newName = ensureValidSpriteName(sprite.name, this)
      sprite.setName(newName)
    }
    sprite.setProject(this)
    sprite.addDisposer(() => sprite.setProject(null))
  }
  /** Add given sprite to project. */
  addSprite(
    sprite: Sprite,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    this.prepareAddSprite(sprite, preserve)
    this.sprites.push(sprite)
    if (!this.zorder.includes(sprite.id)) {
      this.zorder = [...this.zorder, sprite.id]
    }
  }
  /** Add a sprite after the specified reference sprite. */
  addSpriteAfter(
    /** Sprite to be added */
    sprite: Sprite,
    /** ID of the reference sprite */
    referenceId: string,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    const index = this.sprites.findIndex((s) => s.id === referenceId) // ensure referenceId exists
    if (index === -1) throw new Error(`sprite ${referenceId} not found`)

    this.prepareAddSprite(sprite, preserve)
    this.sprites.splice(index + 1, 0, sprite)
    if (!this.zorder.includes(sprite.id)) {
      const idx = this.zorder.indexOf(referenceId)
      if (idx === -1) this.zorder.push(sprite.id)
      else this.zorder.splice(idx + 1, 0, sprite.id)
    }
  }
  /**
   * Move a sprite within the sprites array, without changing the sprite zorder.
   * TODO: Consider merging this with set-sprite-zorder
   */
  moveSprite(from: number, to: number) {
    if (from < 0 || from >= this.sprites.length) throw new Error(`invalid from index: ${from}`)
    if (to < 0 || to >= this.sprites.length) throw new Error(`invalid to index: ${to}`)
    if (from === to) return
    const sprite = this.sprites[from]
    this.sprites.splice(from, 1)
    this.sprites.splice(to, 0, sprite)
  }
  // TODO: Test this method
  private setSpriteZorderIdx(id: string, newIdx: number | ((idx: number, length: number) => number)) {
    const idx = this.zorder.findIndex((v) => v === id)
    if (idx < 0) throw new Error(`sprite ${id} not found in zorder`)
    const newIdxVal = typeof newIdx === 'function' ? newIdx(idx, this.zorder.length) : newIdx
    const newZorder = this.zorder.filter((v) => v !== id)
    newZorder.splice(newIdxVal, 0, id)
    this.zorder = newZorder
  }
  upSpriteZorder(id: string) {
    this.setSpriteZorderIdx(id, (i, len) => Math.min(i + 1, len - 1))
  }
  downSpriteZorder(id: string) {
    this.setSpriteZorderIdx(id, (i) => Math.max(i - 1, 0))
  }
  topSpriteZorder(id: string) {
    this.setSpriteZorderIdx(id, (_, len) => len - 1)
  }
  bottomSpriteZorder(id: string) {
    this.setSpriteZorderIdx(id, 0)
  }

  hasSpriteName(name: string) {
    return this.sprites.some((s) => s.name === name) || this.spriteGens.some((g) => g.name === name)
  }
  private prepareAddSpriteGen(gen: SpriteGen, preserve: boolean) {
    if (!preserve) {
      const newName = ensureValidSpriteName(gen.settings.name, this)
      gen.setSettings({ name: newName })
    }
    gen.setParent(this)
  }
  /** Add given sprite generation to project. */
  addSpriteGen(
    gen: SpriteGen,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    this.prepareAddSpriteGen(gen, preserve)
    this.spriteGens.push(gen)
  }
  removeSpriteGen(id: string) {
    const idx = this.spriteGens.findIndex((g) => g.id === id)
    if (idx < 0) throw new Error(`sprite gen ${id} not found`)
    const [gen] = this.spriteGens.splice(idx, 1)
    gen.dispose()
  }

  removeSound(id: string) {
    const idx = this.sounds.findIndex((s) => s.id === id)
    if (idx < 0) throw new Error(`sound ${id} not found`)
    const [sound] = this.sounds.splice(idx, 1)
    // TODO: it may be better to do `setSoundId(null)` in `Animation`, but for now it is difficult for `Animation` to know when sound is removed
    for (const sprite of this.sprites) {
      for (const animation of sprite.animations) {
        if (animation.sound === sound.id) {
          animation.setSound(null)
        }
      }
    }
    sound.dispose()
  }
  private prepareAddSound(sound: Sound, preserve: boolean) {
    if (!preserve) {
      const newName = ensureValidSoundName(sound.name, this)
      sound.setName(newName)
    }
    sound.setProject(this)
    sound.addDisposer(() => sound.setProject(null))
  }
  /** Add given sound to project. */
  addSound(
    sound: Sound,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    this.prepareAddSound(sound, preserve)
    this.sounds.push(sound)
  }
  /** Add a sound after the specified reference sound. */
  addSoundAfter(
    /** Sound to be added */
    sound: Sound,
    /** ID of the reference sound */
    referenceId: string,
    /**
     * Preserve the name as-is; otherwise correct it to satisfy naming rules and avoid conflicts.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    const index = this.sounds.findIndex((s) => s.id === referenceId) // ensure referenceId exists
    if (index === -1) throw new Error(`sound ${referenceId} not found`)

    this.prepareAddSound(sound, preserve)
    this.sounds.splice(index + 1, 0, sound)
  }
  /** Move a sound within the sounds array, without changing the sound zorder */
  moveSound(from: number, to: number) {
    if (from < 0 || from >= this.sounds.length) throw new Error(`invalid from index: ${from}`)
    if (to < 0 || to >= this.sounds.length) throw new Error(`invalid to index: ${to}`)
    if (from === to) return
    const sound = this.sounds[from]
    this.sounds.splice(from, 1)
    this.sounds.splice(to, 0, sound)
  }

  readonly viewportSize = defaultViewportSize

  private cameraFollowSpriteId: string | null
  get cameraFollowSprite(): Sprite | null {
    if (this.cameraFollowSpriteId == null) return null
    return this.sprites.find((s) => s.id === this.cameraFollowSpriteId) ?? null
  }
  setCameraFollowSprite(spriteId: string | null) {
    this.cameraFollowSpriteId = spriteId
  }

  /**
   * Camera is considered enabled if the map size is larger than viewport size.
   * To keep backward-compatibility, we optionally enables other camera-related features
   * (e.g. audio attenuation, camera following) by checking this flag.
   */
  get isCameraEnabled() {
    const mapSize = this.stage.getMapSize()
    const viewport = this.viewportSize
    return mapSize.width > viewport.width || mapSize.height > viewport.height
  }

  setDisplayName(displayName: string) {
    this.displayName = displayName
  }

  setVisibility(visibility: Visibility) {
    this.visibility = visibility
  }

  setDescription(description: string) {
    this.description = description
  }

  setInstructions(instructions: string) {
    this.instructions = instructions
  }

  /**
   * Mutex for transaction operations on the project.
   * Use this to ensure transactional operations atomicity.
   */
  readonly mutex: Mutex

  // In project editor, we use `bindScreenshotTaker` to register a screenshot taker and
  // update thumbnail automatically. That way, the thumbnail will always reflect the latest changes
  // made to the project (game) content. While there're issues with the current flow,
  // see details in https://github.com/goplus/builder/issues/1807 . TODO: improve the flow.

  private screenshotTaker: ScreenshotTaker | null = null

  private updateThumbnail = debounce(async (signal?: AbortSignal) => {
    try {
      const reactiveThis = reactive(this) as this
      const screenshotTaker = reactiveThis.screenshotTaker
      if (screenshotTaker == null) return
      reactiveThis.thumbnail = await withTimeout(screenshotTimeout, (s) => screenshotTaker('thumbnail', s), signal)
    } catch (e) {
      capture(e, 'failed to update thumbnail')
    }
  }, 300)

  bindScreenshotTaker(st: ScreenshotTaker) {
    if (this.screenshotTaker != null) throw new Error('screenshotTaker already bound')
    const disposable = new Disposable()

    this.screenshotTaker = st
    disposable.addDisposer(() => (this.screenshotTaker = null))

    // Use detached scope to prevent vue component setup from capturing watch-effects below, which are expected to be handled by `bindScreenshotTaker` itself.
    // If not, error `TypeError: Cannot read properties of undefined (reading 'stop')` will be thrown when component unmounted.
    // TODO: we may extract this pattern as a method of class `Disposable`, e.g. `runWithDetachedEffectScope`, to simplify the usage.
    const scope = effectScope(true)
    scope.run(() =>
      watch(
        () => this.exportGameFiles(),
        (_, __, onCleanup) => this.updateThumbnail(getCleanupSignal(onCleanup)),
        { immediate: true }
      )
    )
    disposable.addDisposer(() => scope.stop())

    this.addDisposable(disposable)
    return () => disposable.dispose()
  }

  constructor(owner?: string, name?: string, mutex = new Mutex()) {
    super()
    this.mutex = mutex
    const reactiveThis = reactive(this) as this
    this.owner = owner
    this.name = name
    if (name != null) {
      this.displayName = name
    }
    this.zorder = []
    this.fonts = []
    this.fontPreferences = ['default']
    this.stage = new Stage()
    this.sprites = []
    this.spriteGens = []
    this.sounds = []
    this.addDisposer(() => {
      this.sprites.splice(0).forEach((s) => s.dispose())
      this.spriteGens.splice(0).forEach((g) => g.dispose())
      this.sounds.splice(0).forEach((s) => s.dispose())
      this.zorder = []
      this.fonts.splice(0)
      this.stage.dispose()
      this.tilemap?.dispose()
      this.tilemap = null
    })
    this.cameraFollowSpriteId = null
    this.aiDescription = null
    this.aiDescriptionHash = null
    this.exportGameFilesComputed = computed(() => reactiveThis.exportFilesWithoutMemo('runtime'))
    this.exportFilesComputed = computed(() => reactiveThis.exportFilesWithoutMemo('project'))
    return reactiveThis
  }

  private checkType(type: PartialMetadata['type']) {
    if (type != null && type !== this.type) {
      throw new Error(`Expected ${this.type} project, received ${type}`)
    }
  }

  setMetadata({ type, ...metadata }: PartialMetadata) {
    this.checkType(type)
    assign<GameProject>(this, metadata)
  }

  get metadata(): Readonly<PartialMetadata> {
    return {
      ...this.exportMetadata(),
      remixedFrom: this.remixedFrom,
      viewCount: this.viewCount,
      likeCount: this.likeCount,
      releaseCount: this.releaseCount,
      remixCount: this.remixCount
    }
  }

  private exportMetadata(): PartialMetadata {
    return {
      id: this.id,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      owner: this.owner,
      name: this.name,
      type: this.type,
      displayName: this.displayName,
      revision: this.revision,
      visibility: this.visibility,
      description: this.description,
      instructions: this.instructions,
      thumbnail: this.thumbnail,
      extraSettings: toRaw(this.extraSettings),
      aiDescription: this.aiDescription,
      aiDescriptionHash: this.aiDescriptionHash
    }
  }

  private metadataSource: ProjectSerialized['metadataSource']
  private source: ConfigFile<RawProjectConfig> | null = null
  private supporting: Files = {}
  private fallbackFont: FontFamily | null = null

  async loadFiles(files: Files) {
    const configFile = files[projectConfigFilePath]
    const source = configFile == null ? null : await readConfig<RawProjectConfig>(configFile)
    const config: RawProjectConfig = source?.config ?? {}
    const {
      zorder: rawZorder,
      // For now runConfig will be ignored, as the fixed viewport / run size is used in builder
      // TODO: support customized viewport / run size
      run: runConfig,
      camera: cameraConfig,
      builder_spriteOrder: spriteOrder,
      builder_soundOrder: soundOrder,
      tilemapPath,
      maxFPS,
      fontPreferences,
      ...rawStageConfig
    } = config

    const sounds = await Sound.loadAll(files)
    const sprites = await Sprite.loadAll(files, { sounds })
    const fonts = await FontFamily.loadAll(files)
    const spriteGens = await SpriteGen.loadAll(this, files)
    // Projects created before project-font support have no font config, but may rely on Builder's
    // previous Chinese SVG fallback. Keep the implicit font available to the runner.
    this.fallbackFont = null
    if (fontPreferences == null && fonts.length === 0) {
      const font = createBasicChineseFontFamily()
      this.fallbackFont = font
      fonts.push(font)
      this.fontPreferences = [font.name, 'default']
    } else {
      this.fontPreferences = [...(fontPreferences ?? ['default'])]
    }

    const widgets: RawWidgetConfig[] = []
    const zorder: string[] = []
    rawZorder?.forEach((item) => {
      if (typeof item === 'string') {
        // `item` is a sprite name
        const id = sprites.find((s) => s.name === item)?.id
        if (id == null) {
          console.warn(`sprite ${item} not found`)
          return
        }
        zorder.push(id)
      } else {
        // `item` is a widget config
        widgets.push(item)
      }
    })

    this.maxFPS = maxFPS

    const stageConfig = { ...rawStageConfig, widgets }
    const stage = await Stage.load(stageConfig, files, configFile)

    this.stage.dispose()
    this.stage = stage
    this.sprites.splice(0).forEach((s) => s.dispose())
    for (const sprite of orderBy(sprites, spriteOrder)) {
      this.addSprite(sprite, true)
    }
    this.spriteGens.splice(0).forEach((g) => g.dispose())
    for (const gen of spriteGens) {
      this.addSpriteGen(gen, true)
    }
    this.sounds.splice(0).forEach((s) => s.dispose())
    for (const sound of orderBy(sounds, soundOrder)) {
      this.addSound(sound, true)
    }
    this.zorder = zorder ?? []
    this.fonts.splice(0, this.fonts.length, ...fonts)

    this.tilemap?.dispose()
    this.tilemap = tilemapPath != null ? await Tilemap.load(tilemapPath, assetsDir, files) : null

    // Set camera-follow-sprite
    let cameraFollowSprite: Sprite | null = null
    const cameraOn = cameraConfig?.on || null
    if (cameraOn != null) cameraFollowSprite = this.sprites.find((s) => s.name === cameraOn) ?? null
    this.cameraFollowSpriteId = cameraFollowSprite?.id || null
    this.source = source?.bind(this.buildConfig(this.stage.export({ preserveSource: true })[0])) ?? null
    this.supporting = {}
    this.supporting = supportingFiles(files, this.exportFilesWithoutMemo('project'))
  }

  private buildConfig(stageConfig: RawStageConfig) {
    const { widgets, ...restStageConfig } = stageConfig
    const zorderNames = this.zorder.map((id) => {
      const sprite = this.sprites.find((s) => s.id === id)
      if (sprite == null) throw new Error(`sprite ${id} not found`)
      return sprite.name
    })
    const { width, height } = this.viewportSize
    const config: RawProjectConfig = {
      ...restStageConfig,
      audioAttenuation: this.isCameraEnabled ? 1 : disabledAudioAttenuationFlag, // Enable audio attenuation only when the map is larger than viewport
      audioMaxDistance: Math.max(width, height) * maxAudioAttenuationViewportScale, // Always export audioMaxDistance config for backward-compatibility
      run: { width, height },
      camera: {
        on: this.cameraFollowSprite?.name || ''
      },
      tilemapPath: this.tilemap?.tilemapPath,
      zorder: [...zorderNames, ...(widgets ?? [])],
      builder_spriteOrder: this.sprites.map((s) => s.id),
      builder_soundOrder: this.sounds.map((s) => s.id),
      maxFPS: this.maxFPS ?? 60, // Default is 60 FPS
      fontPreferences: this.fontPreferences
    }
    return config
  }

  private exportFilesWithoutMemo(target: 'project' | 'runtime'): Files {
    const preserveSource = target === 'project'
    const [stageConfig, stageFiles] = this.stage.export({ includeGens: preserveSource, preserveSource })
    const config = this.buildConfig(stageConfig)
    const source = preserveSource ? this.source : null
    const spriteOrderChanged = updateOrder(source, config, 'builder_spriteOrder')
    const soundOrderChanged = updateOrder(source, config, 'builder_soundOrder')
    const file = preserveSource
      ? writeConfig(projectConfigFileName, config, source)
      : fromConfig(projectConfigFileName, config)
    const files: Files = { [projectConfigFilePath]: file }
    if (preserveSource) {
      for (const backdrop of this.stage.backdrops) rememberId(file, backdrop.id, 'backdrop:' + backdrop.name)
      for (const widget of this.stage.widgets) rememberId(file, widget.id, 'widget:' + widget.name)
    }
    addFiles(files, stageFiles)
    if (this.tilemap != null) addFiles(files, this.tilemap.export(assetsDir))
    for (const sprite of this.sprites) {
      addFiles(
        files,
        sprite.export({
          sounds: this.sounds,
          includeGens: preserveSource,
          preserveSource,
          requireId: spriteOrderChanged
        })
      )
    }
    for (const sound of this.sounds) addFiles(files, sound.export({ preserveSource, requireId: soundOrderChanged }))
    const implicitFont = source != null && isEqual(config.fontPreferences, source.initial.fontPreferences)
    for (const font of this.fonts) {
      if (font === this.fallbackFont && implicitFont) continue
      addFiles(files, font.export())
    }
    if (preserveSource) addFiles(files, ...this.spriteGens.map((g) => g.export()), this.supporting)
    return files
  }

  // Use computed refs to avoid unnecessary re-computation when project content is not changed.
  private exportFilesComputed: ComputedRef<Files>
  private exportGameFilesComputed: ComputedRef<Files>

  /**
   * Export all project files, including unfinished generation state.
   * The result is memoized, and will only be re-computed when project content changed.
   * By watching result of this method, you can get notified when project content changed.
   *
   * NOTE: this method may return intermediate result during transactional edits.
   *
   * TODO: we may need to migrate most callers of this method to use some alternative methods that ensure atomicity.
   */
  exportFiles() {
    return toValue(this.exportFilesComputed)
  }

  /**
   * Export game files without unfinished generation state.
   * Used by the game runner, spx code editor (LSP / runtime diagnostics), runtime output
   * clearing, thumbnail generation, and AI description hashing.
   */
  exportGameFiles() {
    return toValue(this.exportGameFilesComputed)
  }

  /** Load with metadata & project files */
  async load({ metadata, files, metadataSource }: ProjectSerialized) {
    // TODO: consume signal
    this.checkType(metadata.type)
    await this.loadFiles(files)
    this.setMetadata(metadata)
    this.metadataSource = metadataSource
  }

  /** Capture the current project under its lock without generating derived metadata. */
  snapshot(): ProjectSerialized {
    return { metadata: this.exportMetadata(), files: this.exportFiles(), metadataSource: this.metadataSource }
  }

  /** Export metadata & project files */
  async export(signal?: AbortSignal): Promise<ProjectSerialized> {
    return this.mutex.runExclusive(async () => {
      this.getSignal().throwIfAborted()
      // Do flush pending thumbnail updates to ensure the exported thumbnail up-to-date.
      // So the caller of `export` (cloud-saving, local-saving, xbp-exporting, etc.) always get the latest thumbnail.
      // For more details, see https://github.com/goplus/builder/issues/1807 .
      await this.updateThumbnail.flush()
      if (isProjectUsingAIInteraction(this)) await this.ensureAIDescription(undefined, signal) // Ensure AI description is available if needed
      return this.snapshot()
    })
  }

  /** Ensure AI description is available */
  async ensureAIDescription(checkForUpdate = false, signal?: AbortSignal) {
    if (this.aiDescription != null && !checkForUpdate) return this.aiDescription

    const files = this.exportGameFiles()
    const currentHash = await hashFiles(files, signal)

    // Generate or update if necessary
    if (this.aiDescription == null || this.aiDescriptionHash !== currentHash) {
      try {
        const content = await this.serializeForAI()
        const spxKnowledge = getSpxProjectKnowledge()
        this.aiDescription = await generateProjectDescription(content, spxKnowledge, signal)
        this.aiDescriptionHash = currentHash
      } catch (e) {
        if (e instanceof Cancelled) throw e
        throw new Error(`failed to generate AI description: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    return this.aiDescription
  }

  /** Serialize for AI use */
  private async serializeForAI() {
    const files = this.exportGameFiles()
    let remaining = aiDescriptionMaxContentLength
    let result = ''
    const skippedSections: string[] = []

    const appendKnownLength = (value: string, valueLength: number) => {
      if (remaining <= 0) return false
      if (valueLength === 0) return true
      const toWrite = Math.min(valueLength, remaining)
      result += unicodeSafeSlice(value, 0, toWrite)
      remaining -= toWrite
      return toWrite === valueLength
    }
    const append = (value: string) => appendKnownLength(value, getStringLengthInCodePoints(value))
    const appendLine = (line: string) => append(`${line}\n`)
    const appendBlankLine = () => append('\n')

    const appendBody = (body: string) => {
      const bodyLength = getStringLengthInCodePoints(body)
      if (bodyLength === 0) return true
      if (bodyLength <= remaining) {
        return appendKnownLength(body, bodyLength)
      }
      if (remaining < aiDescriptionTruncationNoticeLength) {
        return false
      }
      const allowedLength = remaining - aiDescriptionTruncationNoticeLength
      if (allowedLength > 0) {
        appendKnownLength(unicodeSafeSlice(body, 0, allowedLength), allowedLength)
      }
      appendKnownLength(aiDescriptionTruncationNotice, aiDescriptionTruncationNoticeLength)
      return false
    }

    const appendSection = async (title: string, file: File, maxBodyLength?: number) => {
      if (remaining <= 0) {
        skippedSections.push(title)
        return
      }

      const header = `=== ${title} ===`
      const headerLine = `${header}\n`
      const headerLength = getStringLengthInCodePoints(headerLine)
      if (remaining <= headerLength) {
        skippedSections.push(title)
        return
      }

      const body = await toText(file)
      const bodyLength = getStringLengthInCodePoints(body)
      let sectionBudget = remaining - headerLength
      if (maxBodyLength != null) sectionBudget = Math.min(sectionBudget, maxBodyLength)
      if (sectionBudget <= 0) {
        skippedSections.push(title)
        return
      }
      let bodyToAppend = body
      let bodyToAppendLength = bodyLength
      if (bodyLength > sectionBudget) {
        const sliceLength = sectionBudget - aiDescriptionTruncationNoticeLength
        if (sliceLength <= 0) {
          skippedSections.push(title)
          return
        }
        bodyToAppend = unicodeSafeSlice(body, 0, sliceLength) + aiDescriptionTruncationNotice
        bodyToAppendLength = sliceLength + aiDescriptionTruncationNoticeLength
      }

      appendKnownLength(headerLine, headerLength)
      appendKnownLength(bodyToAppend, bodyToAppendLength)
      if (remaining > 0) appendBlankLine()
    }

    const metadataLines: string[] = []
    if (this.name != null && this.name !== '') {
      metadataLines.push(`Game: ${this.name}`)
    }
    if (this.description != null && this.description !== '') {
      metadataLines.push(`Description: ${this.description}`)
    }
    if (this.instructions != null && this.instructions !== '') {
      metadataLines.push(`Instructions: ${this.instructions}`)
    }
    if (metadataLines.length > 0) {
      appendBody(`${metadataLines.join('\n')}\n`)
      if (remaining > 0) appendBlankLine()
    }

    const mainSpxFile = files['main.spx']
    if (mainSpxFile != null) {
      await appendSection('File: main.spx', mainSpxFile, mainFileMaxLength)
    }

    for (const sprite of this.sprites) {
      const spriteFile = files[`${sprite.name}.spx`]
      if (spriteFile != null) {
        await appendSection(`File: ${sprite.name}.spx`, spriteFile, spriteFileMaxLength)
      }
    }

    const projectConfig = files[projectConfigFilePath]
    if (projectConfig != null) {
      await appendSection('Project Config (assets/index.json)', projectConfig, projectConfigMaxLength)
    }

    for (const sprite of this.sprites) {
      const spriteConfigPath = join('assets', 'sprites', sprite.name, 'index.json')
      const spriteConfig = files[spriteConfigPath]
      if (spriteConfig != null) {
        await appendSection(`Sprite Config: ${spriteConfigPath}`, spriteConfig, spriteConfigMaxLength)
      }
    }

    if (skippedSections.length > 0 && remaining > 0) {
      const header = '=== Skipped Sections ==='
      if (remaining > getStringLengthInCodePoints(`${header}\n`)) {
        appendLine(header)
        for (const name of skippedSections) {
          if (remaining <= 0) break
          appendLine(name)
        }
      }
    }

    return result
  }

  /**
   * Ensure image size metadata is populated for all image files.
   * NOTE: For debugging purpose only.
   */
  private async ensureImgSize(forceRecalculate = false) {
    const imgs: File[] = []
    this.sprites.forEach((sprite) => {
      imgs.push(...sprite.getAllCostumes().map((c) => c.img))
    })
    imgs.push(...this.stage.backdrops.map((b) => b.img))
    const startAt = performance.now()
    // eslint-disable-next-line no-console
    console.debug(`Calculating image size for ${imgs.length} images`)
    let skipped = 0
    await Promise.all(
      imgs.map((img) => {
        if (forceRecalculate) img.meta.imgSize = undefined
        if (img.meta.imgSize != null) {
          skipped++
          return
        }
        return getImageSize(img)
      })
    )
    // eslint-disable-next-line no-console
    console.debug(
      `Image size calculation completed in ${performance.now() - startAt} ms. ${imgs.length - skipped} processed, ${skipped} skipped`
    )
  }
}

/** Pattern to detect AI Interaction usage in code */
const aiPlayerPattern = /\sai\.Player/

/** Check if project is using AI Interaction features */
export function isProjectUsingAIInteraction(project: GameProject): boolean {
  // Check stage code
  if (project.stage.code && aiPlayerPattern.test(project.stage.code)) {
    return true
  }

  // Check all sprite codes
  for (const sprite of project.sprites) {
    if (sprite.code && aiPlayerPattern.test(sprite.code)) {
      return true
    }
  }

  return false
}

/** Check if sign-in is required for running the project */
export function isSignInRequiredForProject(project: GameProject): boolean {
  // AI Interaction features require sign-in
  if (isProjectUsingAIInteraction(project)) {
    return true
  }

  // Future features that require sign-in can be added here

  return false
}

/** Get full name for project, which stands for a globally unique identifier for the project */
export function fullName(owner: string, name: string) {
  return `${owner}/${name}`
}

function orderBy<T extends Sprite | Sound>(list: T[], order: string[] | undefined) {
  if (order == null) return list
  return list.slice().sort((a, b) => {
    return order.indexOf(a.id) - order.indexOf(b.id)
  })
}

// Only a new order requires generating IDs. Deletion just drops references to removed resources.
function updateOrder(
  source: ConfigFile<RawProjectConfig> | null,
  config: RawProjectConfig,
  key: 'builder_spriteOrder' | 'builder_soundOrder'
) {
  const current = config[key]!
  const initial = source?.initial[key]
  if (source == null || initial == null) return true
  if (isEqual(initial, current)) return false
  const remaining = new Set(current)
  const survivingOrder = initial.filter((id) => remaining.has(id))
  if (!isEqual(survivingOrder, current)) return true
  config[key] = source.original[key]?.filter((id) => remaining.has(id))
  return false
}
