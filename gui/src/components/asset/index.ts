import { useMessage, useModal } from '@/components/ui'
import { AssetType } from '@/apis/asset'
import { getSupportedAudioExts, imgExts, selectFile } from '@/utils/file'
import { parseScratchFileAssets } from '@/utils/scratch'
import { stripExt } from '@/utils/path'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { useEnsureSignedIn } from '@/utils/user'
import { humanizeAssetType, type AssetGenModel, type AssetModel } from '@/models/spx/common/asset'
import { resourceAnimationName, resourceMonitorName, resourceSpriteName } from '@/models/spx/common/resource'
import { fromNativeFile } from '@/models/common/file'
import { type SpxProject } from '@/models/spx/project'
import { Backdrop } from '@/models/spx/backdrop'
import { Sound } from '@/models/spx/sound'
import { Sprite } from '@/models/spx/sprite'
import { Animation } from '@/models/spx/animation'
import { selectFileWithUploadLimit, selectFilesWithUploadLimit, saveFiles } from '@/models/common/cloud'
import { Monitor } from '@/models/spx/widget/monitor'
import * as assetName from '@/models/spx/common/asset-name'
import { Costume } from '@/models/spx/costume'
import type { Widget } from '@/models/spx/widget'
import { SpriteGen } from '@/models/spx/gen/sprite-gen'
import { BackdropGen } from '@/models/spx/gen/backdrop-gen'
import type { CostumeGen } from '@/models/spx/gen/costume-gen'
import type { AnimationGen } from '@/models/spx/gen/animation-gen'
import type { SpriteResourceGen } from '@/models/spx/gen/sprite-resource-gen'
import RenameModal from '../common/RenameModal.vue'
import SoundRecorderModal from '../editor/stage/sound/SoundRecorderModal.vue'
import { useEditorCtx } from '../editor/EditorContextProvider.vue'
import { getResourceIdentifier, useCodeEditor } from '../editor/spx-code-editor'
import AssetLibraryModal from './library/AssetLibraryModal.vue'
import AssetSaveModal from './library/AssetSaveModal.vue'
import LoadFromScratchModal from './scratch/LoadFromScratchModal.vue'
import PreprocessModal from './preprocessing/PreprocessModal.vue'
import GroupCostumesModal from './animation/GroupCostumesModal.vue'
import AssetLibraryManagementModal from './library/management/AssetLibraryManagementModal.vue'
import SpriteGenModal from './gen/sprite/SpriteGenModal.vue'
import BackdropGenModal from './gen/backdrop/BackdropGenModal.vue'
import type { GenHelpers } from './gen/modal'

export function useGenerateSprite() {
  const editorCtx = useEditorCtx()
  const helpers = useGenHelpers()
  const invokeModal = useModal(SpriteGenModal)
  return async function generateSprite(gen: SpriteGen | null = null) {
    const { project, state } = editorCtx
    const generated = new Set<Sprite>()
    const sprite = await invokeModal({ project, gen, helpers, onGenerated: (s) => generated.add(s) })
    await state.history.doAction(
      {
        name: { en: 'Add sprite', zh: '添加精灵' }
      },
      async () => {
        project.addSprite(sprite)
        await sprite.autoFit()
      }
    )
    if (generated.has(sprite)) void state.genState.spriteResources.suggest(sprite)
    return sprite
  }
}

export function useBackdropGenModal() {
  const invokeModal = useModal(BackdropGenModal)
  return function invokeBackdropGenModal(project: SpxProject) {
    return invokeModal({ project })
  }
}

export function useAddAssetFromLibrary() {
  const editorCtx = useEditorCtx()
  const invokeAssetLibraryModal = useModal(AssetLibraryModal)
  return async function addAssetFromLibrary<T extends AssetType>(project: SpxProject, type: T) {
    const generated = new Set<Sprite>()
    const models = (await invokeAssetLibraryModal({
      project,
      type,
      onGenerated: (sprite) => generated.add(sprite)
    })) as Array<AssetModel<T>>
    const em = humanizeAssetType(type)
    await editorCtx.state.history.doAction(
      {
        name: { en: `Add ${em.en}`, zh: `添加${em.zh}` }
      },
      async () => {
        for (const model of models) {
          if (model instanceof Sprite) {
            project.addSprite(model)
            await model.autoFit()
          } else if (model instanceof Backdrop) {
            project.stage.addBackdrop(model)
          } else if (model instanceof Sound) {
            project.addSound(model)
          }
        }
      }
    )
    for (const model of models) {
      if (model instanceof Sprite && generated.has(model)) {
        void editorCtx.state.genState.spriteResources.suggest(model)
      }
    }
    return models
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
  return async function loadFromScratchModal(project: SpxProject) {
    const file = await selectFile({ accept: ['sb3'] })
    const exportedScratchAssets = await parseScratchFileAssets(file)
    return invokeModal({ project, exportedScratchAssets })
  }
}

export function useAddSpriteFromLocalFile() {
  const editorCtx = useEditorCtx()
  const i18n = useI18n()
  const preprocess = useModal(PreprocessModal)
  return async function addSpriteFromLocalFile(project: SpxProject) {
    const actionMessage = { en: 'Add sprite', zh: '添加精灵' }
    const nativeFiles = await selectFilesWithUploadLimit({ accept: imgExts })
    const files = nativeFiles.map((f) => fromNativeFile(f))
    const spriteNameBase = files.length > 1 ? i18n.t(resourceSpriteName) + '1' : stripExt(files[0].name)
    const sprite = Sprite.create(spriteNameBase)
    const costumes = await preprocess({
      files,
      title: actionMessage,
      confirmText: { en: 'Add', zh: '添加' }
    })
    for (const costume of costumes) {
      sprite.addCostume(costume)
    }
    await editorCtx.state.history.doAction({ name: actionMessage }, async () => {
      project.addSprite(sprite)
      await sprite.autoFit()
    })
    return sprite
  }
}

export function useAddCostumeFromLocalFile() {
  const editorCtx = useEditorCtx()
  const preprocess = useModal(PreprocessModal)
  return async function addCostumeFromLocalFile(sprite: Sprite) {
    const actionMessage = { en: 'Add costume', zh: '添加造型' }
    const nativeFiles = await selectFilesWithUploadLimit({ accept: imgExts })
    const files = nativeFiles.map((f) => fromNativeFile(f))
    const costumes = await preprocess({
      files,
      title: actionMessage,
      confirmText: { en: 'Add', zh: '添加' }
    })
    await editorCtx.state.history.doAction({ name: actionMessage }, async () => {
      const owner = editorCtx.state.genState.spriteResources.owner(sprite)
      for (const costume of costumes) {
        costume.setName(assetName.ensureValidCostumeName(costume.name, owner))
        sprite.addCostume(costume)
      }
    })
    return costumes
  }
}

export function useAddSoundFromLocalFile() {
  const editorCtx = useEditorCtx()
  const m = useMessage()
  const { t } = useI18n()
  const { isOnline } = useNetwork()
  return async function addSoundFromLocalFile(project: SpxProject) {
    const audio = await selectFileWithUploadLimit({ accept: await getSupportedAudioExts() })
    const sound = await Sound.create(stripExt(audio.name), fromNativeFile(audio))

    if (isOnline.value) {
      await m.withLoading(saveFiles(sound.export()), t({ en: 'Uploading files', zh: '上传文件中' }))
    }

    const action = { name: { en: 'Add sound', zh: '添加声音' } }
    await editorCtx.state.history.doAction(action, () => project.addSound(sound))
    return sound
  }
}

export function useAddSoundByRecording() {
  const invokeSoundRecorderModal = useModal(SoundRecorderModal)
  return async function addSoundFromRecording(project: SpxProject): Promise<Sound> {
    return invokeSoundRecorderModal({ project })
  }
}

export function useAddBackdropFromLocalFile() {
  const editorCtx = useEditorCtx()
  const m = useMessage()
  const { t } = useI18n()
  const { isOnline } = useNetwork()
  return async function addBackdropFromLocalFile(project: SpxProject) {
    const img = await selectFileWithUploadLimit({ accept: imgExts })
    const file = fromNativeFile(img)
    const backdrop = await Backdrop.create(stripExt(img.name), file)
    const action = { name: { en: 'Add backdrop', zh: '添加背景' } }

    if (isOnline.value) {
      const [, backdropFiles] = backdrop.export()
      await m.withLoading(saveFiles(backdropFiles), t({ en: 'Uploading files', zh: '上传文件中' }))
    }

    await editorCtx.state.history.doAction(action, () => {
      const stage = project.stage
      stage.addBackdrop(backdrop)
    })
    return backdrop
  }
}

export function useAddAnimationByGroupingCostumes() {
  const editorCtx = useEditorCtx()
  const i18n = useI18n()
  const invokeGroupCostumesModal = useModal(GroupCostumesModal)
  return async function addAnimationByGroupingCostumes(project: SpxProject, sprite: Sprite) {
    const { selectedCostumes, removeCostumes } = await invokeGroupCostumesModal({ sprite })
    const action = { name: { en: 'Group costumes as animation', zh: '合并造型为动画' } }
    return editorCtx.state.history.doAction(action, () => {
      const costumes = selectedCostumes.map((costume) => costume.clone())
      const owner = editorCtx.state.genState.spriteResources.owner(sprite)
      const name = assetName.ensureValidAnimationName(i18n.t(resourceAnimationName) + '1', owner)
      const animation = Animation.create(name, costumes)
      sprite.addAnimation(animation)
      if (removeCostumes) {
        for (let i = selectedCostumes.length - 1; i >= 0; i--) {
          // Do not remove the last costume
          if (sprite.costumes.length <= 1) break
          sprite.removeCostume(selectedCostumes[i].id)
        }
      }
      return animation
    })
  }
}

export function useAddMonitor() {
  const editorCtx = useEditorCtx()
  const i18n = useI18n()
  return async function addMonitor(project: SpxProject) {
    const monitor = await Monitor.create(i18n.t(resourceMonitorName) + '1')
    const action = { name: { en: 'Add monitor', zh: '添加监视器' } }
    await editorCtx.state.history.doAction(action, () => {
      project.stage.addWidget(monitor)
    })
    return monitor
  }
}

export function useRenameSprite() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameSprite(sprite: Sprite) {
    return invokeRenameModal({
      target: {
        name: sprite.name,
        validateName(name) {
          return assetName.validateSpriteName(name, editorCtx.project)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename sprite', zh: '重命名精灵' } }
          await editorCtx.state.history.doAction(action, async () => {
            const oldName = sprite.name
            await codeEditor.renameResource(getResourceIdentifier(sprite), newName)
            sprite.setName(newName)
            for (const widget of editorCtx.project.stage.widgets) {
              if (widget instanceof Monitor && widget.target === oldName) {
                widget.setTarget(newName)
              }
            }
          })
        },
        inputTip: assetName.spriteNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameSound() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameSound(sound: Sound) {
    return invokeRenameModal({
      target: {
        name: sound.name,
        validateName(name) {
          return assetName.validateSoundName(name, editorCtx.project)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename sound', zh: '重命名声音' } }
          await editorCtx.state.history.doAction(action, async () => {
            await codeEditor.renameResource(getResourceIdentifier(sound), newName)
            sound.setName(newName)
          })
        },
        inputTip: assetName.soundNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameCostume() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameCostume(costume: Costume) {
    return invokeRenameModal({
      target: {
        name: costume.name,
        validateName(name) {
          const owner =
            costume.parent instanceof Sprite
              ? editorCtx.state.genState.spriteResources.owner(costume.parent)
              : costume.parent
          return assetName.validateCostumeName(name, owner)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename costume', zh: '重命名造型' } }
          await editorCtx.state.history.doAction(action, async () => {
            await codeEditor.renameResource(getResourceIdentifier(costume), newName)
            costume.setName(newName)
          })
        },
        inputTip: assetName.costumeNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameBackdrop() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameBackdrop(backdrop: Backdrop) {
    return invokeRenameModal({
      target: {
        name: backdrop.name,
        validateName(name) {
          return assetName.validateBackdropName(name, editorCtx.project.stage)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename backdrop', zh: '重命名背景' } }
          await editorCtx.state.history.doAction(action, async () => {
            await codeEditor.renameResource(getResourceIdentifier(backdrop), newName)
            backdrop.setName(newName)
          })
        },
        inputTip: assetName.backdropNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameAnimation() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameAnimation(animation: Animation) {
    return invokeRenameModal({
      target: {
        name: animation.name,
        validateName(name) {
          const owner =
            animation.sprite != null ? editorCtx.state.genState.spriteResources.owner(animation.sprite) : null
          return assetName.validateAnimationName(name, owner)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename animation', zh: '重命名动画' } }
          await editorCtx.state.history.doAction(action, async () => {
            await codeEditor.renameResource(getResourceIdentifier(animation), newName)
            animation.setName(newName)
          })
        },
        inputTip: assetName.animationNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameWidget() {
  const editorCtx = useEditorCtx()
  const codeEditor = useCodeEditor()
  const invokeRenameModal = useModal(RenameModal)
  return async function renameWidget(widget: Widget) {
    return invokeRenameModal({
      target: {
        name: widget.name,
        validateName(name) {
          return assetName.validateWidgetName(name, editorCtx.project.stage)
        },
        async applyName(newName) {
          const action = { name: { en: 'Rename widget', zh: '重命名控件' } }
          await editorCtx.state.history.doAction(action, async () => {
            await codeEditor.renameResource(getResourceIdentifier(widget), newName)
            widget.setName(newName)
          })
        },
        inputTip: assetName.widgetNameTip,
        warning: await codeEditor.getRenameWarning()
      }
    })
  }
}

export function useRenameCostumeGen() {
  const invokeRenameModal = useModal(RenameModal)
  return async function renameCostumeGen(gen: CostumeGen) {
    return invokeRenameModal({
      target: {
        name: gen.settings.name,
        validateName(name) {
          return assetName.validateCostumeName(name, gen.parent)
        },
        async applyName(newName) {
          gen.setName(newName)
        },
        inputTip: assetName.costumeNameTip,
        warning: null
      }
    })
  }
}

export function useRenameAnimationGen() {
  const invokeRenameModal = useModal(RenameModal)
  return async function renameAnimationGen(gen: AnimationGen) {
    return invokeRenameModal({
      target: {
        name: gen.settings.name,
        validateName(name) {
          return assetName.validateAnimationName(name, gen.parent)
        },
        async applyName(newName) {
          gen.setName(newName)
        },
        inputTip: assetName.animationNameTip,
        warning: null
      }
    })
  }
}

export function useAddCostumeGen() {
  const editorCtx = useEditorCtx()
  const ensureSignedIn = useEnsureSignedIn()
  return async function addCostumeGen(sprite: Sprite) {
    await ensureSignedIn()
    return editorCtx.state.genState.spriteResources.addCostume(sprite)
  }
}

export function useAddAnimationGen() {
  const editorCtx = useEditorCtx()
  const ensureSignedIn = useEnsureSignedIn()
  return async function addAnimationGen(sprite: Sprite) {
    await ensureSignedIn()
    return editorCtx.state.genState.spriteResources.addAnimation(sprite)
  }
}

export function useRemoveSpriteResourceGen() {
  const editorCtx = useEditorCtx()
  return function removeSpriteResourceGen(draft: SpriteResourceGen) {
    editorCtx.state.genState.spriteResources.remove(draft)
  }
}

export function useAdoptSpriteResourceGen() {
  const editorCtx = useEditorCtx()
  return function adoptSpriteResourceGen(draft: SpriteResourceGen) {
    return editorCtx.state.genState.spriteResources.adopt(draft, editorCtx.state.history)
  }
}

// TODO: Consider moving to class `GenState`?
function useGenHelpers(): GenHelpers {
  const editorCtx = useEditorCtx()
  function isPersisted(gen: AssetGenModel) {
    if (gen instanceof SpriteGen) return editorCtx.state.genState.sprites.some((s) => s.id === gen.id)
    if (gen instanceof BackdropGen) return editorCtx.state.genState.backdrops.some((b) => b.id === gen.id)
    throw new Error('Unsupported gen type')
  }
  function getPos(gen: AssetGenModel) {
    if (gen instanceof SpriteGen) return editorCtx.state.genState.getSpritePos(gen)
    if (gen instanceof BackdropGen) return editorCtx.state.genState.getBackdropPos(gen)
    throw new Error('Unsupported gen type')
  }
  return { isPersisted, getPos }
}
