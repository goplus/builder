<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  UICheckbox,
  UIForm,
  UIFormItem,
  UITextInput,
  UIButton,
  UIFormDialog,
  UIRadio,
  UIRadioGroup,
  UILoading,
  UIError,
  useForm,
  useConfirmDialog
} from '@/components/ui'
import { type AssetData, addAsset, listSignedInUserAssets, Visibility, getAsset, updateAsset } from '@/apis/asset'
import { useMessageHandle } from '@/utils/exception'
import { Backdrop } from '@/models/game/backdrop'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import { validateAssetDisplayName, getAssetDisplayNameTip } from '@/models/game/common/asset-name'
import type { AssetModel, PartialAssetData } from '@/models/game/common/asset'
import { backdrop2Asset, humanizeAssetType, sound2Asset, sprite2Asset } from '@/models/game/common/asset'
import { useI18n } from '@/utils/i18n'
import { useQuery } from '@/utils/query'
import { useSignedIn } from '@/stores/user'
import BackdropPreview from './BackdropPreview.vue'
import SpritePreview from './SpritePreview.vue'
import SoundPreview from './SoundPreview.vue'
import { localOwnerName, registerAsset, saveLocalFiles } from './demo/library'

const props = defineProps<{
  visible: boolean
  local?: boolean
  model: AssetModel
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [shareId?: string]
}>()

const signedIn = useSignedIn()
const shareAfterSave = ref(false)
const advancedLibraryEnabled = computed(() => !props.local && signedIn.user?.capabilities.canManageAssets === true)

const { t } = useI18n()

const {
  data: existedAsset,
  isLoading,
  error,
  refetch
} = useQuery({
  queryFn: async () => {
    if (!advancedLibraryEnabled.value) return null
    const metadata = props.model.assetMetadata
    if (metadata == null || metadata.id == null || metadata.owner !== signedIn.username) return null
    return getAsset(metadata.id).catch((e) => {
      console.warn('failed to get existed asset', e)
      return null
    })
  },
  failureSummaryMessage: {
    en: 'Failed to check existed asset',
    zh: '查找已存在素材失败'
  }
})

enum Action {
  /** Save by updating existed asset */
  Update = 'update',
  /** Save by creating new asset */
  Create = 'create'
}

const form = useForm({
  name: [props.model.name, (n) => t(validateAssetDisplayName(n) ?? null)],
  action: [Action.Create]
})

watch(existedAsset, (ea) => {
  if (ea == null) return
  form.value.name = ea.displayName
  form.value.action = Action.Update
})

const confirm = useConfirmDialog()

const handleSubmit = useMessageHandle(
  async () => {
    const save = props.local ? saveLocalFiles : undefined
    let params: PartialAssetData
    if (props.model instanceof Backdrop) {
      params = await backdrop2Asset(props.model, save)
    } else if (props.model instanceof Sound) {
      params = await sound2Asset(props.model, save)
    } else if (props.model instanceof Sprite) {
      params = await sprite2Asset(props.model, save)
    } else {
      throw new Error(`unknown asset type ${props.model}`)
    }

    let saved: AssetData
    if (props.local) {
      saved = {
        ...params,
        id: crypto.randomUUID(),
        displayName: form.value.name,
        description: '',
        extraSettings: params.extraSettings ?? {},
        owner: localOwnerName(),
        visibility: Visibility.Private
      }
    } else if (existedAsset.value != null && form.value.action === Action.Update) {
      const { id, visibility, description, extraSettings } = existedAsset.value
      saved = await updateAsset(id, {
        displayName: form.value.name,
        type: params.type,
        description: params.description ?? description,
        extraSettings: params.extraSettings ?? extraSettings,
        files: params.files,
        filesHash: params.filesHash,
        visibility
      })
    } else {
      saved = await addAssetWithPartialData(params)
    }
    const { files, ...metadata } = saved
    props.model.setAssetMetadata(metadata)
    const id = props.local || shareAfterSave.value ? await registerAsset(saved, props.model) : undefined
    emit('resolved', shareAfterSave.value ? id : undefined)
    return saved
  },
  { en: 'Failed to save asset', zh: '保存失败' },
  (asset) => ({ en: `Asset ${asset.displayName} saved`, zh: `素材 ${asset.displayName} 保存成功` })
)

async function addAssetWithPartialData({
  type,
  description = '',
  extraSettings = {},
  files,
  filesHash
}: PartialAssetData) {
  const { data: assets } = await listSignedInUserAssets({
    pageSize: 1, // we only need to know if the asset with the same filesHash exists
    pageIndex: 1,
    type,
    filesHash,
    orderBy: 'createdAt',
    sortOrder: 'desc'
  })
  if (assets.length) {
    const assetTypeName = humanizeAssetType(type)
    await confirm({
      type: 'warning',
      title: t({
        en: `Duplicate ${assetTypeName} confirmation`,
        zh: `${assetTypeName}重复确认`
      }),
      content: t({
        en: `The ${assetTypeName} you uploaded [${form.value.name}] is the same as the existing ${assetTypeName} [${assets[0].displayName}] in the asset library. Are you sure you want to add this ${assetTypeName} to the asset library?`,
        zh: `你上传的${assetTypeName}「${form.value.name}」与已存在于素材库中的${assetTypeName}「${assets[0].displayName}」内容相同。是否确认需要将此${assetTypeName}添加到素材库中？`
      })
    })
  }

  return addAsset({
    displayName: form.value.name,
    type,
    description,
    extraSettings,
    files,
    filesHash,
    visibility: Visibility.Private
  })
}
</script>

<template>
  <UIFormDialog
    :radar="{ name: 'asset-save-modal', desc: 'Modal for saving assets to the asset library' }"
    :title="$t({ en: 'Save to asset library', zh: '保存到素材库' })"
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <UILoading :visible="isLoading" cover />
    <UIError v-if="error != null" :retry="refetch">
      {{ $t(error.userMessage) }}
    </UIError>
    <UIForm v-else :form="form" @submit="handleSubmit.fn">
      <main class="flex">
        <div class="flex-none px-6 py-5">
          <BackdropPreview
            v-if="model instanceof Backdrop"
            class="h-21 w-28 rounded-sm bg-grey-300"
            :backdrop="model"
          />
          <SpritePreview v-if="model instanceof Sprite" class="h-21 w-28 rounded-sm bg-grey-300" :sprite="model" />
          <SoundPreview v-if="model instanceof Sound" class="h-21 w-28 rounded-sm bg-grey-300" :sound="model" />
        </div>
        <div class="flex-[1_1_0] px-6 pt-5 pb-10">
          <UIFormItem path="name">
            <UITextInput
              v-model:value="form.value.name"
              v-radar="{ name: 'asset-name-input', desc: 'Input field for asset display name' }"
            />
            <template #tip>{{ $t(getAssetDisplayNameTip()) }}</template>
          </UIFormItem>
          <UIFormItem
            v-if="advancedLibraryEnabled && existedAsset != null"
            :label="$t({ en: 'Save Action', zh: '保存行为' })"
            path="mode"
          >
            <UIRadioGroup v-model:value="form.value.action">
              <UIRadio
                :value="Action.Update"
                :label="
                  $t({
                    en: `Update existed asset (${existedAsset.displayName})`,
                    zh: `更新已有素材（${existedAsset.displayName}）`
                  })
                "
              />
              <UIRadio :value="Action.Create" :label="$t({ en: 'Create new asset', zh: '创建新素材' })" />
            </UIRadioGroup>
          </UIFormItem>
          <UICheckbox
            v-model:checked="shareAfterSave"
            v-radar="{ name: 'share-after-save', desc: 'Check and share after saving' }"
            class="mt-4"
          >
            {{ $t({ zh: '保存后设置链接分享', en: 'Set up link sharing after saving' }) }}
          </UICheckbox>
        </div>
      </main>
      <footer class="flex justify-center">
        <UIButton
          v-radar="{ name: 'save-button', desc: 'Click to save asset to the library' }"
          type="primary"
          html-type="submit"
          :disabled="isLoading"
          :loading="handleSubmit.isLoading.value"
        >
          {{ shareAfterSave ? $t({ en: 'Save and continue', zh: '保存并继续' }) : $t({ en: 'Save', zh: '保存' }) }}
        </UIButton>
      </footer>
    </UIForm>
  </UIFormDialog>
</template>
