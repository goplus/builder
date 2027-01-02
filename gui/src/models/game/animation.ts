import { reactive } from 'vue'
import { nanoid } from 'nanoid'

import { Disposable } from '@/utils/disposable'
import { ConfigSource } from '../common/source'
import { ensureValidCostumeName, getAnimationName, validateAnimationName } from './common/asset-name'
import type { Costume, Pivot as CostumePivot } from './costume'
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
  frameFps?: number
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

type AnimationConfigOptions = {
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

  get costumeNamePrefix() {
    // Costumes of animation will be added to sprite's costumes for spx to run,
    // we add prefix for costume name to avoid naming conflict in sprite's costumes.
    // It's important to keep the prefix backward compatible.
    return `__animation_${this.name}_`
  }

  private frames: Costume[] = []

  /** Attached animations share the inclusive range in their sprite, in either direction. */
  get costumes(): Costume[] {
    if (!this.sprite || !this.frames.length) return this.frames
    const all = this.sprite.getAllCostumes()
    const from = all.indexOf(this.frames[0])
    const to = all.indexOf(this.frames[this.frames.length - 1])
    if (from < 0 || to < 0) throw new Error('Animation frame no longer belongs to the sprite')
    return from <= to ? all.slice(from, to + 1) : all.slice(to, from + 1).reverse()
  }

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
    if (this.sprite) throw new Error('Set the frame range before attaching an animation')
    this.frames = []
    for (const costume of costumes) {
      if (!costume.parent) costume.setParent(this)
      if (!preserve && costume.parent === this) costume.setName(ensureValidCostumeName(costume.name, this))
      this.frames.push(costume)
    }
    if (this.initialDuration != null && costumes.length) {
      this.setDuration(this.initialDuration)
      this.initialDuration = null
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
  get duration() {
    return this.costumes.length / this.frameFps
  }

  private initialDuration: number | null
  /** SPX stores an integral frame rate. Duration reflects the actual playback time. */
  frameFps: number

  setDuration(duration: number) {
    if (duration <= 0 || !Number.isFinite(duration)) throw new Error('Expected a positive duration')
    if (!this.costumes.length) this.initialDuration = duration
    else {
      const fps = this.costumes.length / duration
      this.frameFps = Math.max(1, Math.ceil(fps - fps * Number.EPSILON))
    }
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
    this.frameFps =
      inits?.frameFps && Number.isSafeInteger(inits.frameFps) && inits.frameFps > 0 ? inits.frameFps : defaultFps
    this.initialDuration = inits?.duration || null
    this.sound = inits?.sound ?? null
    this.soundPlayback = inits?.soundPlayback ?? AnimationSoundPlayback.Once
    this.id = inits?.id ?? nanoid()

    return reactive(this) as this
  }

  clone(preserveId = false, mapped?: Map<Costume, Costume>) {
    const animation = new Animation(this.name, {
      id: preserveId ? this.id : undefined,
      frameFps: this.frameFps,
      sound: this.sound ?? undefined,
      soundPlayback: this.soundPlayback
    })
    const costumes = this.costumes.map((c) => mapped?.get(c) ?? c.clone(preserveId))
    animation.setCostumes(costumes, true)
    animation.source = this.source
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
    { sounds, includeId = true }: AnimationConfigOptions,
    runtimeId?: string
  ) {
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
    if (!costumes[fromIndex] || !costumes[toIndex]) throw new Error('Invalid animation range')
    const animationCostumes =
      fromIndex <= toIndex ? costumes.slice(fromIndex, toIndex + 1) : costumes.slice(toIndex, fromIndex + 1).reverse()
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
      frameFps: frameFps ?? fps,
      sound: soundId,
      soundPlayback
    })
    animation.setCostumes(animationCostumes, true)
    if (includeId) animation.source = new ConfigSource(original, animation.buildConfig({ sounds }))
    return animation
  }

  /** SPX references the two endpoints of the range in the sprite's costume list. */
  buildConfig({ sounds, includeId = true }: AnimationConfigOptions): RawAnimationConfig {
    const first = this.frames[0]
    const last = this.frames[this.frames.length - 1]
    const config: RawAnimationConfig = {
      frameFrom: first?.exportName(this.sprite ? first.framePrefix : this.costumeNamePrefix),
      frameTo: last?.exportName(this.sprite ? last.framePrefix : this.costumeNamePrefix),
      frameFps: this.frameFps
    }
    const soundName = sounds.find((s) => s.id === this.sound)?.name
    if (soundName != null) {
      if (this.soundPlayback === AnimationSoundPlayback.Loop) config.onPlay = { play: soundName }
      else config.onStart = { play: soundName }
    }
    if (includeId) config.builder_id = this.id
    if (!includeId || !this.source) return config
    const result = this.source.update(config)
    // Index-based legacy ranges need new indices even if the endpoint names did not change.
    if (this.sprite) {
      const all = this.sprite.getAllCostumes()
      for (const [key, legacy, c] of [
        ['frameFrom', 'from', first],
        ['frameTo', 'to', last]
      ] as const) {
        if (typeof this.source.original[legacy] === 'number' && this.source.original[key] == null) {
          result[legacy] = all.indexOf(c)
          delete result[key]
        }
      }
    }
    return result
  }
}

function getCostumeIndex(costumes: Costume[], costume: string | number) {
  if (typeof costume === 'number') return costume
  const index = costumes.findIndex((c) => c.name === costume)
  if (index === -1) throw new Error(`costume ${costume} not found`)
  return index
}
