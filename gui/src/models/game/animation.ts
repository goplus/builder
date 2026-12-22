import { reactive } from 'vue'
import { nanoid } from 'nanoid'

import { Disposable } from '@/utils/disposable'
import { ensureValidCostumeName, getAnimationName, validateAnimationName } from './common/asset-name'
import { ConfigSource, addFiles, rememberId } from '../common/source'
import type { Files, File } from '../common/file'
import type { Costume, RawCostumeConfig, Pivot as CostumePivot } from './costume'
import type { Sprite } from './sprite'
import type { Sound } from './sound'

type ActionConfig = {
  /** Sound name to play */
  play?: string
  // not supported by builder:
  costumes?: unknown
}

export const defaultFps = 10

export enum AnimationSoundPlayback {
  /** Play once and let the sound complete independently of the animation. */
  Once = 'once',
  /** Loop during each animation playback and stop when the animation stops. */
  Loop = 'loop'
}

export type AnimationInits = {
  id?: string
  /** Duration (in seconds) for animation to be played once */
  duration?: number
  sound?: string
  soundPlayback?: AnimationSoundPlayback
}

export type RawAnimationConfig = {
  builder_id?: string
  frameFrom?: string
  frameTo?: string
  frameFps?: number
  onPlay?: ActionConfig

  // legacy APIs, for compatibility only:
  from?: number | string
  to?: number | string
  fps?: number
  onStart?: ActionConfig

  // not supported by builder:
  duration?: number
  anitype?: number
  isLoop?: boolean
}

export type AnimationExportLoadOptions = {
  sounds: Sound[]
  includeId?: boolean
}

export class Animation extends Disposable {
  private source: ConfigSource<RawAnimationConfig> | null = null
  id: string

  sprite: Sprite | null = null
  setSprite(sprite: Sprite | null) {
    this.sprite = sprite
  }

  name: string
  setName(name: string) {
    const err = validateAnimationName(name, this.sprite)
    if (err != null) throw new Error(`invalid name ${name}: ${err.en}`)
    this.name = name
  }

  private get costumeNamePrefix() {
    // Costumes of animation will be added to sprite's costumes for spx to run,
    // we add prefix for costume name to avoid naming conflict in sprite's costumes.
    // It's important to keep the prefix backward compatible.
    return `__animation_${this.name}_`
  }

  costumes: Costume[]
  hasCostumeName(name: string) {
    return this.costumes.some((c) => c.name === name)
  }
  // For now, detailed methods to manipulate costumes are not needed, we may implement them later
  setCostumes(
    costumes: Costume[],
    /**
     * Preserve frame names and duration; otherwise correct names and initialize zero duration.
     * Used when loading or cloning existing data.
     */
    preserve = false
  ) {
    for (const costume of costumes) {
      costume.setParent(this)
      if (!preserve) {
        costume.setName(ensureValidCostumeName(costume.name, this))
      }
    }
    this.costumes = costumes
    if (!preserve && this.duration === 0) {
      this.duration = costumes.length / defaultFps
    }
  }

  applyCostumesPivotChange(dCostumePivot: CostumePivot) {
    for (const c of this.costumes) {
      c.setPivot({
        x: c.pivot.x + dCostumePivot.x,
        y: c.pivot.y + dCostumePivot.y
      })
    }
  }

  /** Duration (in seconds) for animation to be played once */
  duration: number
  setDuration(duration: number) {
    this.duration = duration
  }

  sound: string | null
  setSound(soundId: string | null) {
    this.sound = soundId
  }

  soundPlayback: AnimationSoundPlayback
  setSoundPlayback(playback: AnimationSoundPlayback) {
    this.soundPlayback = playback
  }

  constructor(name: string, inits?: AnimationInits) {
    super()
    this.name = name
    this.costumes = []
    this.duration = inits?.duration ?? 0
    this.sound = inits?.sound ?? null
    this.soundPlayback = inits?.soundPlayback ?? AnimationSoundPlayback.Once
    this.id = inits?.id ?? nanoid()

    return reactive(this) as this
  }

  clone(preserveId = false) {
    const animation = new Animation(this.name, {
      id: preserveId ? this.id : undefined,
      duration: this.duration,
      sound: this.sound ?? undefined,
      soundPlayback: this.soundPlayback
    })
    const costumes = this.costumes.map((c) => c.clone(preserveId))
    animation.setCostumes(costumes, true)
    return animation
  }

  /**
   * Create instance with default inits
   * NOTE: the "default" means default behavior for builder, not the default behavior of spx
   */
  static create(nameBase: string, costumes: Costume[], inits?: AnimationInits) {
    const animation = new Animation(getAnimationName(null, nameBase), inits)
    animation.setCostumes(costumes)
    return animation
  }

  static load(
    name: string,
    original: RawAnimationConfig,
    costumes: Costume[],
    { sounds, includeId = true }: AnimationExportLoadOptions,
    runtimeId?: string
  ): [animation: Animation, animationCostumeNames: string[]] {
    const {
      builder_id: id,
      frameFrom,
      frameTo,
      frameFps,
      from,
      to,
      fps,
      onPlay,
      onStart,
      duration: spxDuration,
      isLoop,
      anitype
    } = original
    const finalFrom = frameFrom ?? from
    const finalTo = frameTo ?? to

    if (finalFrom == null || finalTo == null) throw new Error(`from and to expected for Animation ${name}`)
    const fromIndex = getCostumeIndex(costumes, finalFrom)
    const toIndex = getCostumeIndex(costumes, finalTo)
    const animationCostumes = costumes.slice(fromIndex, toIndex + 1).map((c) => c.clone(true))
    const duration = animationCostumes.length / (frameFps ?? fps ?? defaultFps)
    // drop spx `duration`, which is different from ours
    if (spxDuration != null) console.warn(`unsupported field: duration for animation ${name}`)
    if (isLoop != null) console.warn(`unsupported field: isLoop for animation ${name}`)
    if (anitype != null) console.warn(`unsupported field: anitype for animation ${name}`)
    let soundId: string | undefined = undefined
    let soundPlayback = AnimationSoundPlayback.Once
    let soundName: string | undefined = undefined
    if (onPlay?.play != null) {
      soundName = onPlay.play
      soundPlayback = AnimationSoundPlayback.Loop
    } else if (onStart?.play != null) {
      soundName = onStart.play
      soundPlayback = AnimationSoundPlayback.Once
    }
    if (soundName != null) {
      const sound = sounds.find((s) => s.name === soundName)
      if (sound == null) console.warn(`Sound ${soundName} not found when creating animation ${name}`)
      else {
        soundId = sound.id
      }
    }
    const animation = new Animation(name, {
      id: includeId ? id ?? runtimeId : undefined,
      duration,
      sound: soundId,
      soundPlayback
    })
    const animationCostumeNames = animationCostumes.map((c) => c.name)
    for (const costume of animationCostumes) {
      if (costume.name.startsWith(animation.costumeNamePrefix)) {
        costume.setName(costume.name.slice(animation.costumeNamePrefix.length), true)
      }
    }
    animation.setCostumes(animationCostumes, true)
    if (includeId) animation.source = new ConfigSource(original, animation.export('', { sounds })[0])
    return [animation, animationCostumeNames]
  }

  /** Record the frame names as serialized in the sprite snapshot. */
  rememberFrameIds(file: File) {
    for (const costume of this.costumes)
      rememberId(file, costume.id, 'costume:' + costume.exportName(this.costumeNamePrefix))
  }

  export(
    /** Path of directory which contains the sprite's config file */
    basePath: string,
    { sounds, includeId = true }: AnimationExportLoadOptions
  ): [RawAnimationConfig, RawCostumeConfig[], Files] {
    const costumeConfigs: RawCostumeConfig[] = []
    const files: Files = {}
    for (const costume of this.costumes) {
      const [costumeConfig, costumeFiles] = costume.export({
        basePath,
        includeId,
        namePrefix: this.costumeNamePrefix
      })
      costumeConfigs.push(costumeConfig)
      addFiles(files, costumeFiles)
    }
    const config: RawAnimationConfig = {
      frameFrom: costumeConfigs[0]?.name,
      frameTo: costumeConfigs[costumeConfigs.length - 1]?.name,
      frameFps: Math.ceil(this.costumes.length / this.duration)
    }
    const soundName = sounds.find((s) => s.id === this.sound)?.name
    if (soundName != null) {
      if (this.soundPlayback === AnimationSoundPlayback.Loop) config.onPlay = { play: soundName }
      else config.onStart = { play: soundName }
    }
    if (includeId) config.builder_id = this.id
    return [includeId && this.source ? this.source.update(config) : config, costumeConfigs, files]
  }
}

function getCostumeIndex(costumes: Costume[], costume: string | number) {
  if (typeof costume === 'number') return costume
  const index = costumes.findIndex((c) => c.name === costume)
  if (index === -1) throw new Error(`costume ${costume} not found`)
  return index
}
