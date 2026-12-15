import { watch } from 'vue'
import type { OnCleanup } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import type { GameProject } from '@/models/game/project'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import type { AssetGenModel } from '@/models/game/common/asset'

export interface GenHelpers {
  isPersisted(gen: AssetGenModel): boolean
  persist(gen: AssetGenModel): Promise<void>
  getPos(gen: AssetGenModel): Promise<{ x: number; y: number } | null>
}

/** Init a sprite-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initSpriteGen(project: GameProject, helpers: GenHelpers, onCleanup: OnCleanup) {
  const g = new SpriteGen(project)
  let persisting = false
  let cleanedUp = false
  const unwatch = watch(
    () => g.isPreparePhase,
    (isPreparePhase) => {
      // Persist the gen when prepare phase is over, which means
      // the user has confirmed the basic settings and starts to generate the content.
      if (!isPreparePhase && !persisting) {
        persisting = true
        helpers.persist(g).catch((e) => {
          persisting = false
          if (cleanedUp && !helpers.isPersisted(g)) {
            g.cancel()
            g.dispose()
          }
          capture(e)
        })
      }
    }
  )
  onCleanup(() => {
    cleanedUp = true
    unwatch()
    if (persisting || helpers.isPersisted(g)) return
    g.cancel()
    g.dispose()
  })
  return g
}

/** Init a backdrop-gen instance for asset generation modals, and handle its lifecycle properly. */
export function initBackdropGen(project: GameProject, onCleanup: OnCleanup) {
  const g = new BackdropGen(project)
  onCleanup(() => {
    g.cancel()
    g.dispose()
  })
  return g
}
