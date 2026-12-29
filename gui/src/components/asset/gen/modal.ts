import type { Ref } from 'vue'
import type { OnCleanup } from '@/utils/disposable'
import { useI18n } from '@/utils/i18n'
import { AssetType } from '@/apis/asset'
import type { GameProject } from '@/models/game/project'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { SoundGen } from '@/models/game/gen/sound-gen'
import { humanizeAssetType, type AssetGenModel } from '@/models/game/common/asset'
import { useConfirmDialog, useMessage, type UIModalDialog } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import type { GenState } from '@/components/editor/game/gen'

export interface GenHelpers {
  isPersisted(gen: AssetGenModel): boolean
  getPos(gen: AssetGenModel): Promise<{ x: number; y: number } | null>
}

function cancelGen(gen: AssetGenModel, genState: GenState) {
  if (gen instanceof SpriteGen) void gen.cancel()
  else if (gen instanceof SoundGen) void genState.cancelSoundGen(gen)
  else void genState.cancel(gen)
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

/** Handles the lifecycle of a new generation in a modal, which is dropped on cleanup unless persisted to the project by then. */
export function initGen<T extends BackdropGen | SoundGen>(
  gen: T,
  genState: GenState,
  helpers: GenHelpers,
  onCleanup: OnCleanup
) {
  onCleanup(() => {
    if (helpers.isPersisted(gen)) return
    cancelGen(gen, genState)
    gen.dispose()
  })
  return gen
}

/**
 * Prepares a modal for leaving its generation. A persisted one goes on in the project, so the modal shrinks towards
 * its item in the editor, or tells where to find it if the list is not in view. Otherwise the user confirms the loss.
 */
export function useLeaveGen(modalRef: Ref<InstanceType<typeof UIModalDialog> | null>, getHelpers: () => GenHelpers) {
  const i18n = useI18n()
  const m = useMessage()
  const confirm = useConfirmDialog()
  const { genState } = useGameEditorState()
  return async function leaveGen(type: AssetType, gen: AssetGenModel) {
    const { en, zh } = humanizeAssetType(type)
    if (!getHelpers().isPersisted(gen)) {
      await confirm({
        title: i18n.t({ zh: `退出${zh}生成？`, en: `Exit ${en} generation?` }),
        content: i18n.t({
          zh: '当前内容不会被保存，确定要退出吗？',
          en: 'Current progress will not be saved. Are you sure to exit?'
        }),
        confirmText: i18n.t({ en: 'Exit', zh: '退出' })
      })
    }
    // Cancel without waiting for the unmount, which comes only after the leave transition of the modal.
    if (!getHelpers().isPersisted(gen)) return cancelGen(gen, genState)
    const pos = await getHelpers().getPos(gen)
    if (pos != null) {
      modalRef.value?.setTransformOrigin(pos)
      return
    }
    m.info(
      i18n.t({
        en: `You can find the generation in the stage's ${en} list.`,
        zh: `可以在舞台的${zh}列表中查看生成任务。`
      })
    )
  }
}
