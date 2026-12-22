/**
 * @file class Project
 * @desc Object-model definition for Project
 */

import { isEqual } from 'lodash'
import { reactive } from 'vue'

import { join } from '@/utils/path'
import { ProjectType } from '@/apis/project'
import { ConfigFile, readConfig, writeConfig, addFiles, supportingFiles, rememberId } from '../common/source'
import { type Files, fromConfig } from '../common/file'
import { ensureValidSpriteName, ensureValidSoundName } from './common/asset-name'
import { defaultMapSize, Stage, type RawStageConfig } from './stage'
import { DumbTilemap as Tilemap } from './tilemap'
import { Sprite } from './sprite'
import { SpriteGen } from './gen/sprite-gen'
import { Sound } from './sound'
import { createBasicChineseFontFamily, FontFamily } from './font'
import type { RawWidgetConfig } from './widget'
import { Project, type ProjectSerialized } from '@/models/project'

const projectConfigFileName = 'index.json'
const assetsDir = 'assets'
export const projectConfigFilePath = join(assetsDir, projectConfigFileName)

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

export type ViewportSize = {
  width: number
  height: number
}

const defaultViewportSize: ViewportSize = defaultMapSize
const maxAudioAttenuationViewportScale = 1.6 // The maximum scaling factor for the viewport
const disabledAudioAttenuationFlag = 0

export class GameProject extends Project {
  readonly type = ProjectType.Game
  maxFPS?: number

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

  setFontPreferences(fontPreferences: string[]) {
    this.fontPreferences = [...fontPreferences]
  }

  addFont(font: FontFamily) {
    if (this.fonts.some((item) => item.name === font.name)) throw new Error(`font ${font.name} already exists`)
    this.fonts.push(font)
  }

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

  constructor(key: string | null = null) {
    super(key)
    const reactiveThis = reactive(this) as this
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
    this.exportGame = this.createExport((project) => project.exportFiles(false))
    return reactiveThis
  }

  private source: ConfigFile<RawProjectConfig> | null = null
  private supporting: Files = {}
  private fallbackFont: FontFamily | null = null

  protected async loadFiles(files: Files) {
    // TODO: consume signal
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
    this.supporting = supportingFiles(files, this.exportFiles())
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

  protected exportFiles(preserveSource = true): Files {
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

  /** Export a playable snapshot without unfinished generation state. */
  readonly exportGame: () => ProjectSerialized

  /** Detect AI Interaction in stage and sprite code, independent of any stored description. */
  usesAIInteraction() {
    return aiPlayerPattern.test(this.stage.code) || this.sprites.some((sprite) => aiPlayerPattern.test(sprite.code))
  }

  /** Whether running this game requires a signed-in user. */
  requiresSignInToRun() {
    return this.usesAIInteraction()
  }
}

const aiPlayerPattern = /\sai\.Player/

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
