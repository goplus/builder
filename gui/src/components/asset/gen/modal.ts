import type { OnCleanup } from '@/utils/disposable'
import type { GameProject } from '@/models/game/project'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { SoundGen, type SoundGenMode } from '@/models/game/gen/sound-gen'
import type { AssetGenModel } from '@/models/game/common/asset'

export interface GenHelpers {
  isPersisted(gen: AssetGenModel): boolean
  getPos(gen: AssetGenModel): Promise<{ x: number; y: number } | null>
}

/** Init a sprite-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initSpriteGen(project: GameProject, onCleanup: OnCleanup) {
  const g = new SpriteGen(project)
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}

/** Init a backdrop-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initBackdropGen(onCleanup: OnCleanup) {
  const g = new BackdropGen()
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}

/** Init a sound-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initSoundGen(onCleanup: OnCleanup, initialMode: SoundGenMode = 'sound') {
  const g = new SoundGen({ mode: initialMode })
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}
