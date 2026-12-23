import { mergeSignals } from '@/utils/disposable'
import { getSupportedAudioExts, imgExts, selectFile } from '@/utils/file'
import { parseScratchFileAssets } from '@/utils/scratch'
import { stripExt } from '@/utils/path'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { useEnsureSignedIn } from '@/utils/user'
import { AssetType } from '@/apis/asset'
import { humanizeAssetType, type AssetGenModel, type AssetModel } from '@/models/game/common/asset'
import { resourceAnimationName, resourceMonitorName, resourceSpriteName } from '@/models/game/common/resource'
import { fromNativeFile } from '@/models/common/file'
import { type GameProject } from '@/models/game/project'
import { Backdrop } from '@/models/game/backdrop'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { Animation } from '@/models/game/animation'
import { selectFileWithUploadLimit, selectFilesWithUploadLimit, saveFiles } from '@/models/common/cloud'
import { Monitor } from '@/models/game/widget/monitor'
import * as assetName from '@/models/game/common/asset-name'
import { Costume } from '@/models/game/costume'
import type { Widget } from '@/models/game/widget'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import type { CostumeGen } from '@/models/game/gen/costume-gen'
import type { AnimationGen } from '@/models/game/gen/animation-gen'
import { useMessage, useModal } from '@/components/ui'
import RenameModal from '../common/RenameModal.vue'
import SoundRecorderModal from '../editor/game/stage/sound/SoundRecorderModal.vue'
import type { GameEditorContext } from '../editor/game/editor-state'
import { useGameEditorContext } from '../editor/game/EditorContextProvider.vue'
import type { GenState } from '../editor/game/gen'
import { getResourceIdentifier, useCodeEditor } from '../editor/game/spx-code-editor'
import AssetLibraryModal from './library/AssetLibraryModal.vue'
import AssetSaveModal from './library/AssetSaveModal.vue'
import LoadFromScratchModal from './scratch/LoadFromScratchModal.vue'
import PreprocessModal from './preprocessing/PreprocessModal.vue'
import GroupCostumesModal from './animation/GroupCostumesModal.vue'
import AssetLibraryManagementModal from './library/management/AssetLibraryManagementModal.vue'
import SpriteGenModal from './gen/sprite/SpriteGenModal.vue'
import BackdropGenModal from './gen/backdrop/BackdropGenModal.vue'
import SoundGenModal from './gen/sound/SoundGenModal.vue'
import type { GenHelpers } from './gen/modal'

async function addSpriteOrGen(project: GameProject, item: Sprite | SpriteGen, genState: GenState) {
  if (item instanceof SpriteGen) {
    const sprite = await item.finish()
    void genState.cancelSpriteGen(item)
    // Remove the gen before adding the finished sprite so bidirectional name checks do not conflict with itself.
    if (project.spriteGens.some((g) => g.id === item.id)) project.removeSpriteGen(item.id)
    project.addSprite(sprite)
    await sprite.autoFit()
    return sprite
  }
  project.addSprite(item)
  await item.autoFit()
  return item
}

export function useAddSpriteByGen() {
  const editorCtx = useGameEditorContext()
  const helpers = useGenHelpers()
  const invokeModal = useModal(SpriteGenModal)
  const ensureSignedIn = useEnsureSignedIn()
  return async function addSpriteByGen(project: GameProject, gen?: SpriteGen) {
    const signal = editorCtx.editing.getSignal()
    await ensureSignedIn()
    const { sprite: item, generated } = await invokeModal(
      { project, gen, helpers, genState: editorCtx.state.genState },
      { signal }
    )
    const sprite = await editorCtx.history.doAction(
      { name: { en: 'Add sprite', zh: '添加精灵' } },
      () => addSpriteOrGen(project, item, editorCtx.state.genState),
      () => signal.throwIfAborted()
    )
    return { sprite, generated }
  }
}

export function useAddBackdropByGen() {
  const editorCtx = useGameEditorContext()
  const invokeModal = useModal(BackdropGenModal)
  const ensureSignedIn = useEnsureSignedIn()
  return async function addBackdropByGen(project: GameProject) {
    const signal = editorCtx.editing.getSignal()
    await ensureSignedIn()
    const backdrop = await invokeModal({ project }, { signal })
    await editorCtx.history.doAction(
      { name: { en: 'Add backdrop', zh: '添加背景' } },
      () => {
        project.stage.addBackdrop(backdrop)
      },
      () => signal.throwIfAborted()
    )
    return backdrop
  }
}

export function useAddSoundByGen() {
  const editorCtx = useGameEditorContext()
  const invokeModal = useModal(SoundGenModal)
  const ensureSignedIn = useEnsureSignedIn()
  return async function addSoundByGen(project: GameProject) {
    await ensureSignedIn()
    const sound = await invokeModal({ project })
    await editorCtx.history.doAction({ name: { en: 'Add sound', zh: '添加声音' } }, () => {
      project.addSound(sound)
    })
    return sound
  }
}

export function useAddAssetFromLibrary() {
  const editorCtx = useGameEditorContext()
  const invokeAssetLibraryModal = useModal(AssetLibraryModal)
  return async function addAssetFromLibrary<T extends AssetType>(project: GameProject, type: T) {
    const signal = editorCtx.editing.getSignal()
    const { models, generated } = await invokeAssetLibraryModal({ project, type }, { signal })
    const assetModels = models as Array<AssetModel<T>>
    const em = humanizeAssetType(type)
    await editorCtx.history.doAction(
      {
        name: { en: `Add ${em.en}`, zh: `添加${em.zh}` }
      },
      async () => {
        for (const model of assetModels) {
          if (model instanceof Sprite) {
            project.addSprite(model)
            await model.autoFit()
          } else if (model instanceof Backdrop) {
            project.stage.addBackdrop(model)
          } else if (model instanceof Sound) {
            project.addSound(model)
          }
        }
      },
      () => signal.throwIfAborted()
    )
    return { models: assetModels, generated }
  }
}

export function useSaveAssetToLibrary() {
  const invokeAssetSaveModal = useModal(AssetSaveModal)
  return function saveAssetToLibrary(model: AssetModel) {
    return invokeAssetSaveModal({ model })
  }
}

export function useAssetLibraryManagement() {
  const invokeAssetLibraryManagementModal = useModal(AssetLibraryManagementModal)
  return function manageAssetLibrary(type: AssetType) {
    return invokeAssetLibraryManagementModal({ type })
  }
}

export function useLoadFromScratchModal() {
  const invokeModal = useModal(LoadFromScratchModal)
  return async function loadFromScratchModal({ project, history, editing }: GameEditorContext) {
    const file = await selectFile({ accept: ['sb3'] })
    const exportedScratchAssets = await parseScratchFileAssets(file)
    return invokeModal({ project, history, exportedScratchAssets }, { signal: editing.getSignal() })
  }
}

export function useAddSpriteFromLocalFile() {
  const editorCtx = useGameEditorContext()
  const i18n = useI18n()
  const preprocess = useModal(PreprocessModal)
  return async function addSpriteFromLocalFile(project: GameProject) {
    const signal = editorCtx.editing.getSignal()
    const actionMessage = { en: 'Add sprite', zh: '添加精灵' }
    const nativeFiles = await selectFilesWithUploadLimit({ accept: imgExts })
    const files = nativeFiles.map((f) => fromNativeFile(f))
    const spriteNameBase = files.length > 1 ? i18n.t(resourceSpriteName) + '1' : stripExt(files[0].name)
    const sprite = Sprite.create(spriteNameBase)
    const costumes = await preprocess(
      {
        files,
        title: actionMessage,
        confirmText: { en: 'Add', zh: '添加' }
      },
      { signal }
    )
    for (const costume of costumes) {
      sprite.addCostume(costume)
    }
    await editorCtx.history.doAction(
      { name: actionMessage },
      async () => {
        project.addSprite(sprite)
        await sprite.autoFit()
      },
      () => signal.throwIfAborted()
    )
    return sprite
  }
}

export function useAddCostumeFromLocalFile() {
  const editorCtx = useGameEditorContext()
  const preprocess = useModal(PreprocessModal)
  return async function addCostumeFromLocalFile(sprite: Sprite) {
    const signal = mergeSignals(editorCtx.editing.getSignal(), sprite.getSignal())
    const actionMessage = { en: 'Add costume', zh: '添加造型' }
    const nativeFiles = await selectFilesWithUploadLimit({ accept: imgExts })
    const files = nativeFiles.map((f) => fromNativeFile(f))
    const costumes = await preprocess(
      {
        files,
        title: actionMessage,
        confirmText: { en: 'Add', zh: '添加' }
      },
      { signal }
    )
    await editorCtx.history.doAction(
      { name: actionMessage },
      async () => {
        for (const costume of costumes) sprite.addCostume(costume)
      },
      () => signal.throwIfAborted()
    )
    return costumes
  }
}

export function useAddSoundFromLocalFile() {
  const editorCtx = useGameEditorContext()
  const m = useMessage()
  const { t } = useI18n()
  const { isOnline } = useNetwork()
  return async function addSoundFromLocalFile(project: GameProject) {
    const audio = await selectFileWithUploadLimit({ accept: await getSupportedAudioExts() })
    const sound = await Sound.create(stripExt(audio.name), fromNativeFile(audio))

    if (isOnline.value) {
      await m.withLoading(saveFiles(sound.export()), t({ en: 'Uploading files', zh: '上传文件中' }))
    }

    const action = { name: { en: 'Add sound', zh: '添加声音' } }
    await editorCtx.history.doAction(action, () => project.addSound(sound))
    return sound
  }
}

export function useAddSoundByRecording() {
  const { history, editing } = useGameEditorContext()
  const invokeSoundRecorderModal = useModal(SoundRecorderModal)
  return async function addSoundFromRecording(project: GameProject): Promise<Sound> {
    return invokeSoundRecorderModal({ project, history }, { signal: editing.getSignal() })
  }
}

export function useAddBackdropFromLocalFile() {
  const editorCtx = useGameEditorContext()
  const m = useMessage()
  const { t } = useI18n()
  const { isOnline } = useNetwork()
  return async function addBackdropFromLocalFile(project: GameProject) {
    const img = await selectFileWithUploadLimit({ accept: imgExts })
    const file = fromNativeFile(img)
    const backdrop = await Backdrop.create(stripExt(img.name), file)
    const action = { name: { en: 'Add backdrop', zh: '添加背景' } }

    if (isOnline.value) {
      const [, backdropFiles] = backdrop.export()
      await m.withLoading(saveFiles(backdropFiles), t({ en: 'Uploading files', zh: '上传文件中' }))
    }

    await editorCtx.history.doAction(action, () => {
      const stage = project.stage
      stage.addBackdrop(backdrop)
    })
    return backdrop
  }
}

export function useAddAnimationByGroupingCostumes() {
  const editorCtx = useGameEditorContext()
  const i18n = useI18n()
  const invokeGroupCostumesModal = useModal(GroupCostumesModal)
  return async function addAnimationByGroupingCostumes(project: GameProject, sprite: Sprite) {
    const signal = mergeSignals(editorCtx.editing.getSignal(), sprite.getSignal())
    const { selectedCostumes, removeCostumes } = await invokeGroupCostumesModal({ sprite }, { signal })
    const action = { name: { en: 'Group costumes as animation', zh: '合并造型为动画' } }
    return editorCtx.history.doAction(
      action,
      () => {
        const costumes = selectedCostumes.map((costume) => costume.clone())
        const animation = Animation.create(i18n.t(resourceAnimationName) + '1', costumes)
        sprite.addAnimation(animation)
        if (removeCostumes) {
          for (let i = selectedCostumes.length - 1; i >= 0; i--) {
            // Do not remove the last costume
            if (sprite.costumes.length <= 1) break
            sprite.removeCostume(selectedCostumes[i].id)
          }
        }
        return animation
      },
      () => signal.throwIfAborted()
    )
  }
}

export function useAddMonitor() {
  const editorCtx = useGameEditorContext()
  const i18n = useI18n()
  return async function addMonitor(project: GameProject) {
    const monitor = await Monitor.create(i18n.t(resourceMonitorName) + '1')
    const action = { name: { en: 'Add monitor', zh: '添加监视器' } }
    await editorCtx.history.doAction(action, () => {
      project.stage.addWidget(monitor)
    })
    return monitor
  }
}

export function useRenameSprite() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameSprite(sprite: Sprite) {
    const signal = mergeSignals(codeEditor.getSignal(), sprite.getSignal())
    return invokeRenameModal(
      {
        target: {
          name: sprite.name,
          validateName(name) {
            return assetName.validateSpriteName(name, editorCtx.project)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename sprite', zh: '重命名精灵' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                const oldName = sprite.name
                await codeEditor.renameResource(getResourceIdentifier(sprite), newName)
                signal.throwIfAborted()
                sprite.setName(newName)
                for (const widget of editorCtx.project.stage.widgets) {
                  if (widget instanceof Monitor && widget.target === oldName) {
                    widget.setTarget(newName)
                  }
                }
              },
              () => signal.throwIfAborted()
            )
          },
          inputTip: assetName.spriteNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal }
    )
  }
}

export function useRenameSound() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameSound(sound: Sound) {
    const signal = mergeSignals(codeEditor.getSignal(), sound.getSignal())
    return invokeRenameModal(
      {
        target: {
          name: sound.name,
          validateName(name) {
            return assetName.validateSoundName(name, editorCtx.project)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename sound', zh: '重命名声音' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                await codeEditor.renameResource(getResourceIdentifier(sound), newName)
                signal.throwIfAborted()
                sound.setName(newName)
              },
              () => signal.throwIfAborted()
            )
          },
          inputTip: assetName.soundNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal }
    )
  }
}

export function useRenameCostume() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameCostume(costume: Costume) {
    return invokeRenameModal(
      {
        target: {
          name: costume.name,
          validateName(name) {
            return assetName.validateCostumeName(name, costume.parent)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename costume', zh: '重命名造型' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                await codeEditor.renameResource(getResourceIdentifier(costume), newName)
                codeEditor.getSignal().throwIfAborted()
                costume.setName(newName)
              },
              () => codeEditor.getSignal().throwIfAborted()
            )
          },
          inputTip: assetName.costumeNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal: codeEditor.getSignal() }
    )
  }
}

export function useRenameBackdrop() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameBackdrop(backdrop: Backdrop) {
    return invokeRenameModal(
      {
        target: {
          name: backdrop.name,
          validateName(name) {
            return assetName.validateBackdropName(name, editorCtx.project.stage)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename backdrop', zh: '重命名背景' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                await codeEditor.renameResource(getResourceIdentifier(backdrop), newName)
                codeEditor.getSignal().throwIfAborted()
                backdrop.setName(newName)
              },
              () => codeEditor.getSignal().throwIfAborted()
            )
          },
          inputTip: assetName.backdropNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal: codeEditor.getSignal() }
    )
  }
}

export function useRenameAnimation() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameAnimation(animation: Animation) {
    const signal = mergeSignals(codeEditor.getSignal(), animation.getSignal())
    return invokeRenameModal(
      {
        target: {
          name: animation.name,
          validateName(name) {
            return assetName.validateAnimationName(name, animation.sprite)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename animation', zh: '重命名动画' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                await codeEditor.renameResource(getResourceIdentifier(animation), newName)
                signal.throwIfAborted()
                animation.setName(newName)
              },
              () => signal.throwIfAborted()
            )
          },
          inputTip: assetName.animationNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal }
    )
  }
}

export function useRenameWidget() {
  const editorCtx = useGameEditorContext()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameWidget(widget: Widget) {
    return invokeRenameModal(
      {
        target: {
          name: widget.name,
          validateName(name) {
            return assetName.validateWidgetName(name, editorCtx.project.stage)
          },
          async applyName(newName) {
            const action = { name: { en: 'Rename widget', zh: '重命名控件' } }
            await editorCtx.history.doAction(
              action,
              async () => {
                await codeEditor.renameResource(getResourceIdentifier(widget), newName)
                codeEditor.getSignal().throwIfAborted()
                widget.setName(newName)
              },
              () => codeEditor.getSignal().throwIfAborted()
            )
          },
          inputTip: assetName.widgetNameTip,
          warning: await codeEditor.getRenameWarning()
        }
      },
      { signal: codeEditor.getSignal() }
    )
  }
}

export function useRenameCostumeGen() {
  const editorCtx = useGameEditorContext()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameCostumeGen(gen: CostumeGen) {
    const signal = editorCtx.editing.getSignal()
    return invokeRenameModal(
      {
        target: {
          name: gen.settings.name,
          validateName(name) {
            return assetName.validateCostumeName(name, gen.parent)
          },
          async applyName(newName) {
            if (gen.parent instanceof Sprite) {
              const action = { name: { en: 'Rename costume', zh: '重命名造型' } }
              await editorCtx.history.doAction(
                action,
                () => gen.setName(newName),
                () => signal.throwIfAborted()
              )
            } else {
              gen.setName(newName)
            }
          },
          inputTip: assetName.costumeNameTip,
          warning: null
        }
      },
      { signal }
    )
  }
}

export function useRenameAnimationGen() {
  const editorCtx = useGameEditorContext()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameAnimationGen(gen: AnimationGen) {
    const signal = editorCtx.editing.getSignal()
    return invokeRenameModal(
      {
        target: {
          name: gen.settings.name,
          validateName(name) {
            return assetName.validateAnimationName(name, gen.parent)
          },
          async applyName(newName) {
            if (gen.parent instanceof Sprite) {
              const action = { name: { en: 'Rename animation', zh: '重命名动画' } }
              await editorCtx.history.doAction(
                action,
                () => gen.setName(newName),
                () => signal.throwIfAborted()
              )
            } else {
              gen.setName(newName)
            }
          },
          inputTip: assetName.animationNameTip,
          warning: null
        }
      },
      { signal }
    )
  }
}

function useGenHelpers(): GenHelpers {
  const editorCtx = useGameEditorContext()
  function isPersisted(gen: AssetGenModel) {
    if (gen instanceof SpriteGen) return editorCtx.project.spriteGens.some((s) => s.id === gen.id)
    if (gen instanceof BackdropGen) return editorCtx.project.stage.backdropGens.some((b) => b.id === gen.id)
    throw new Error('Unsupported gen type')
  }
  function getPos(gen: AssetGenModel) {
    if (gen instanceof SpriteGen) return editorCtx.state.genState.getSpritePos(gen)
    if (gen instanceof BackdropGen) return editorCtx.state.genState.getBackdropPos(gen)
    throw new Error('Unsupported gen type')
  }
  return { isPersisted, getPos }
}
