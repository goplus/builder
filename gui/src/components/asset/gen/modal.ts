import type { Ref } from 'vue'
import type { OnCleanup } from '@/utils/disposable'
import { useI18n } from '@/utils/i18n'
import type { AssetType } from '@/apis/asset'
import type { GameProject } from '@/models/game/project'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { SoundGen } from '@/models/game/gen/sound-gen'
import { humanizeAssetType, type AssetGenModel } from '@/models/game/common/asset'
import { useMessage, type UIModalDialog } from '@/components/ui'
import type { GenState } from '@/components/editor/game/gen'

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

/**
 * Init a backdrop-gen instance for asset generation modals.
 * Unless it is persisted to the project by then, the generation is dropped on cleanup.
 */
export function initBackdropGen(genState: GenState, helpers: GenHelpers, onCleanup: OnCleanup) {
  const g = new BackdropGen()
  onCleanup(() => dropUnlessPersisted(g, genState, helpers))
  return g
}

/** Init a sound-gen instance for asset generation modals. See `initBackdropGen` for its lifecycle. */
export function initSoundGen(genState: GenState, helpers: GenHelpers, onCleanup: OnCleanup) {
  const g = new SoundGen()
  onCleanup(() => dropUnlessPersisted(g, genState, helpers))
  return g
}

function dropUnlessPersisted(gen: BackdropGen | SoundGen, genState: GenState, helpers: GenHelpers) {
  if (helpers.isPersisted(gen)) return
  void genState.cancel(gen)
  gen.dispose()
}

/** Shrinks the modal towards the generation's item in the editor, or tells where to find it if the list is not in view. */
export function useCollapseTarget(
  modalRef: Ref<InstanceType<typeof UIModalDialog> | null>,
  getHelpers: () => GenHelpers
) {
  const i18n = useI18n()
  const m = useMessage()
  return async function setCollapseTarget(type: AssetType, gen: AssetGenModel) {
    const pos = await getHelpers().getPos(gen)
    if (pos != null) {
      modalRef.value?.setTransformOrigin(pos)
      return
    }
    const { en, zh } = humanizeAssetType(type)
    m.info(
      i18n.t({
        en: `You can find the generation in the stage's ${en} list.`,
        zh: `可以在舞台的${zh}列表中查看生成任务。`
      })
    )
  }
}
