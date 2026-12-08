import type { OnCleanup } from '@/utils/disposable'
import { I18n } from '@/utils/i18n'
import type { GameProject } from '@/models/game/project'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import type { AssetGenModel } from '@/models/game/common/asset'

export interface GenHelpers {
  isPersisted(gen: AssetGenModel): boolean
  getPos(gen: AssetGenModel): Promise<{ x: number; y: number } | null>
}

/** Init a sprite-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initSpriteGen(i18n: I18n, project: GameProject, onCleanup: OnCleanup) {
  const g = new SpriteGen(i18n, project)
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}

/** Init a backdrop-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initBackdropGen(i18n: I18n, project: GameProject, onCleanup: OnCleanup) {
  const g = new BackdropGen(i18n, project)
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}
