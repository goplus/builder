<script lang="ts">
const searchRecommendations: Record<AssetType, LocaleMessage[]> = {
  [AssetType.Sprite]: [
    { en: 'People', zh: '人物' },
    { en: 'Animals', zh: '动物' },
    { en: 'Fantasy', zh: '幻想' },
    { en: 'UI', zh: '界面' }
  ],
  [AssetType.Backdrop]: [
    { en: 'Grassland', zh: '草地' },
    { en: 'Desert', zh: '沙漠' },
    { en: 'Street', zh: '街道' },
    { en: 'UI', zh: '界面' }
  ],
  [AssetType.Sound]: [
    // TODO: discussion needed
  ]
}
</script>

<script lang="ts" setup>
import { computed, ref, shallowReactive, shallowRef, watch, h, useTemplateRef } from 'vue'
import { debounce } from 'lodash'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { useWatchResult } from '@/utils/utils'
import { useQuery } from '@/utils/query'
import { useEnsureSignedIn } from '@/utils/user'
import { useSignedIn } from '@/stores/user'
import { listAssets, listSignedInUserAssets, AssetType, type AssetData, Visibility } from '@/apis/asset'
import { type GameProject } from '@/models/game/project'
import {
  asset2Backdrop,
  asset2Sound,
  asset2Sprite,
  humanizeAssetType,
  type AssetModel
} from '@/models/game/common/asset'
import type { Sprite } from '@/models/game/sprite'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { BackdropGen } from '@/models/game/gen/backdrop-gen'
import {
  UITextInput,
  UIPagination,
  UIButton,
  UIChipRadioGroup,
  UIChipRadio,
  UIIcon,
  UIModalDialog,
  UIModalClose,
  useModal,
  useConfirmDialog
} from '@/components/ui'
import ListResultWrapper from '@/components/common/ListResultWrapper.vue'
import SpriteSettingsInput from '@/components/asset/gen/sprite/SpriteSettingsInput.vue'
import BackdropSettingsInput from '@/components/asset/gen/backdrop/BackdropSettingsInput.vue'
import SpriteGenPhaseSettings from '../gen/sprite/SpriteGenPhaseSettings.vue'
import BackdropGenComp from '../gen/backdrop/BackdropGen.vue'
import { initBackdropGen, initSpriteGen } from '../gen/modal'
import { getAssetListEmptyMessage } from './empty-message'
import SoundItem from './SoundItem.vue'
import SpriteItem from './SpriteItem.vue'
import BackdropItem from './BackdropItem.vue'
import VisualAssetPreview from './VisualAssetPreview.vue'
import { assetListLoadError } from './messages'
import { isLocalEditor, localOwnerName, registerAsset, submissionId, useDemoLibrary } from './demo/library'
import { libraryPage, search, toAsset, recommendations } from './demo/model'
import AssetShareModal from './demo/AssetShareModal.vue'

import genAssetIcon from './gen-asset.svg?raw'
import spriteBanner from './asset-library-sprite-banner.png'
import backdropBanner from './asset-library-backdrop-banner.png'
import soundBanner from './asset-library-sound-banner.png'

const props = defineProps<{
  type: AssetType
  visible: boolean
  project: GameProject
  source?: 'personal' | 'public'
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [result: { models: AssetModel[]; generated: boolean }]
}>()

const i18n = useI18n()
const local = isLocalEditor(props.project)
const localOwner = local ? localOwnerName() : undefined
const signedIn = useSignedIn()
const { catalog, state } = useDemoLibrary()
const openShare = useModal(AssetShareModal)
const searchInput = ref('')
const keyword = ref('')
watch(
  searchInput,
  debounce(() => {
    keyword.value = searchInput.value
  }, 500)
)

const ItemComponent = computed(
  () =>
    ({
      [AssetType.Sound]: SoundItem,
      [AssetType.Sprite]: SpriteItem,
      [AssetType.Backdrop]: BackdropItem
    })[props.type]
)
const genVersion = ref(0)
function resetGen() {
  genVersion.value++
}

const gen = useWatchResult(
  () => [props.type, props.project, genVersion.value] as const, // depend on genVersion so that it resets when genVersion changes
  ([type, project], onCleanup) => {
    if (local) return null
    if (type === AssetType.Sprite) return initSpriteGen(project, onCleanup)
    if (type === AssetType.Backdrop) return initBackdropGen(onCleanup)
    if (type === AssetType.Sound) return null
    throw new Error(`Unsupported asset type: ${type}`)
  }
)

// When search results are empty, SettingsInput is shown inline and may modify gen state.
// Reset gen on keyword change to avoid stale state if the user searches again without entering gen phase.
// TODO: Recreating gen on every keyword change might be too frequent. Consider constructing it only when needed.
watch(keyword, resetGen)

const headerStyle = computed(() => {
  const banner = {
    [AssetType.Sprite]: spriteBanner,
    [AssetType.Backdrop]: backdropBanner,
    [AssetType.Sound]: soundBanner
  }[props.type]
  return {
    backgroundImage: `url(${banner})`
  }
})

const entityMessage = computed(() => humanizeAssetType(props.type))

const recommended = computed(() => (local ? recommendations[props.type] : searchRecommendations[props.type]))
const librarySource = ref<'public' | 'personal'>(props.source ?? 'public')

const page = shallowRef(1)
const numInRow = 7
const numInColumn = 6
const pageSize = numInRow * numInColumn
const pageTotal = computed(() => Math.ceil((queryRet.data.value?.total ?? 0) / pageSize))

watch(
  () => [keyword.value, librarySource.value],
  () => (page.value = 1)
)

const queryRet = useQuery({
  queryFn: () => {
    const source = librarySource.value
    const offset = (page.value - 1) * pageSize
    const matches = search(
      state.value,
      source,
      keyword.value,
      props.type,
      local ? catalog.value : catalog.value.filter((s) => s.asset),
      localOwner,
      signedIn.username ?? 'guest'
    )
    const assets = matches
      .filter((sample) => local || source !== 'personal' || sample.owner !== signedIn.username)
      .map((sample) => toAsset(sample, i18n.t(sample.name), state.value[sample.id].status))
    if (local) return Promise.resolve({ data: assets.slice(offset, offset + pageSize), total: assets.length })
    const params = { pageSize, type: props.type, keyword: keyword.value }
    const fetchPage = (pageIndex: number) =>
      source === 'personal'
        ? listSignedInUserAssets({ ...params, pageIndex })
        : listAssets({ ...params, pageIndex, visibility: Visibility.Public })
    return assets.length ? libraryPage(assets, page.value, pageSize, fetchPage) : fetchPage(page.value)
  },
  failureSummaryMessage: assetListLoadError
})

const resultTooFew = computed(() => {
  const ret = queryRet.data.value
  if (ret == null) return false
  return ret.total <= numInRow // When the result can be displayed in one row (numInRow items per row), show generation suggestions
})
const isLastPage = computed(() => {
  return page.value === pageTotal.value
})
const shouldShowGenSuggestion = computed(() => {
  return (resultTooFew.value || isLastPage.value) && gen.value != null && librarySource.value === 'public'
})

const selected = shallowReactive<AssetData[]>([])
const previewId = ref<string | null>(null)
const results = computed(() => queryRet.data.value?.data ?? [])
const previewIndex = computed(() => results.value.findIndex((asset) => asset.id === previewId.value))
const preview = computed(() => results.value[previewIndex.value])
const previewAction = computed(() =>
  preview.value && isSelected(preview.value)
    ? { zh: '取消选中', en: 'Deselect' }
    : { zh: `选中${entityMessage.value.zh}`, en: `Select ${entityMessage.value.en}` }
)
const previewPane = useTemplateRef<HTMLElement>('previewPane')
let previewTrigger: HTMLElement | null = null

function openPreview(asset: AssetData, event: MouseEvent) {
  previewTrigger = event.currentTarget as HTMLElement
  previewId.value = asset.id
}

watch(
  preview,
  (asset, previous) => {
    if (!asset) {
      previewId.value = null
      previewTrigger?.focus({ preventScroll: true })
      previewTrigger = null
    } else if (!previous) previewPane.value?.focus()
  },
  { flush: 'post' }
)

function togglePreviewSelection(asset: AssetData) {
  handleAssetClick(asset)
  previewId.value = null
}

const shareTarget = computed(() => {
  if (librarySource.value !== 'personal' || selected.length !== 1) return null
  const asset = selected[0]
  return asset.owner === (local ? localOwner : signedIn.username) ? asset : null
})
const handleShare = useMessageHandle(
  async () => {
    if (!shareTarget.value) return
    await openShare({ id: await registerAsset(shareTarget.value) })
  },
  { zh: '无法打开分享设置', en: 'Failed to open sharing settings' }
).fn

const handleConfirm = useMessageHandle(
  async () => {
    const assetModels = await Promise.all(
      selected.map((data) => {
        if (data.type === AssetType.Sprite) return asset2Sprite(data)
        if (data.type === AssetType.Backdrop) return asset2Backdrop(data)
        if (data.type === AssetType.Sound) return asset2Sound(data)
        throw new Error(`Unsupported asset type: ${data.type}`)
      })
    )
    emit('resolved', { models: assetModels, generated: false })
  },
  { en: 'Failed to parse asset', zh: '素材解析失败' }
)

function isSelected(asset: AssetData) {
  return selected.some((a) => a.id === asset.id)
}

async function handleAssetClick(asset: AssetData) {
  const index = selected.findIndex((a) => a.id === asset.id)
  if (index < 0) selected.push(asset)
  else selected.splice(index, 1)
}

/** If the user is generating an asset. */
const isGenerating = ref(false)

const ensureSignedIn = useEnsureSignedIn()

const handleGenStart = useMessageHandle(
  async () => {
    await ensureSignedIn()
    isGenerating.value = true
  },
  {
    en: 'Failed to start generation',
    zh: '进入素材生成失败'
  }
).fn

// Handle returning from generation to asset library:
// reset search criteria and recreate gen to prevent unexpected intermediate states.
const handleBackFromGen = useMessageHandle(
  async () => {
    await confirm({
      title: i18n.t({ zh: '返回素材库', en: 'Return to asset library' }),
      content: i18n.t({
        zh: '当前内容不会被保存，确定要返回吗？',
        en: 'Current progress will not be saved. Are you sure to return?'
      }),
      confirmText: i18n.t({ en: 'Return', zh: '返回' })
    })

    searchInput.value = ''
    keyword.value = ''
    isGenerating.value = false
    resetGen()
  },
  {
    en: 'Failed to return to asset library',
    zh: '返回素材库失败'
  }
).fn

function handleGenResolved(model: AssetModel) {
  emit('resolved', { models: [model], generated: false })
}

const GenComp = computed(() => {
  const g = gen.value
  if (g instanceof SpriteGen) {
    return (attrs: Record<string, unknown>) =>
      h(SpriteGenPhaseSettings, {
        ...attrs,
        gen: g,
        descriptionPlaceholder: keyword.value.trim(),
        onResolved: ({ sprite, generated }: { sprite: Sprite; generated: boolean }) =>
          emit('resolved', { models: [sprite], generated })
      })
  } else if (g instanceof BackdropGen) {
    return (attrs: Record<string, unknown>) =>
      h(BackdropGenComp, {
        ...attrs,
        gen: g,
        project: props.project,
        descriptionPlaceholder: keyword.value.trim(),
        onResolved: handleGenResolved
      })
  }
  return null
})

const confirm = useConfirmDialog()

const handleModalClose = useMessageHandle(
  async () => {
    if (gen.value == null || !isGenerating.value) {
      emit('cancelled')
      return
    }
    const em = entityMessage.value
    await confirm({
      title: i18n.t({ zh: `退出${em.zh}生成？`, en: `Exit ${em.en} generation?` }),
      content: i18n.t({
        zh: '当前内容不会被保存，确定要退出吗？',
        en: 'Current progress will not be saved. Are you sure to exit?'
      }),
      confirmText: i18n.t({ en: 'Exit', zh: '退出' })
    })
    emit('cancelled')
  },
  { en: 'Failed to exit modal', zh: '退出失败' }
).fn

const title = computed(() => {
  const em = entityMessage.value
  if (isGenerating.value) return { en: `Generate ${em.en}`, zh: `生成${em.zh}` }
  return { en: `Choose ${em.en}s`, zh: `选择${em.zh}` }
})
</script>

<template>
  <UIModalDialog
    :radar="{ name: 'asset-library-modal', desc: `Modal for choosing ${entityMessage.en}s from the asset library` }"
    style="width: 1076px; height: min(800px, calc(100dvh - 32px))"
    :visible="visible"
    mask-closable
    @update:visible="preview ? (previewId = null) : handleModalClose()"
  >
    <header class="h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <div class="flex min-w-0 items-center gap-xl">
        <UIButton
          v-if="preview"
          v-radar="{
            name: 'back-to-library',
            label: $t({ en: 'Back to library', zh: '返回素材库' }),
            desc: 'Return to the asset list'
          }"
          class="-rotate-90"
          type="white"
          shape="square"
          icon="arrowAlt"
          @click="previewId = null"
        />
        <UIButton
          v-if="isGenerating"
          class="-rotate-90"
          type="white"
          shape="square"
          icon="arrowAlt"
          @click="handleBackFromGen"
        ></UIButton>
        <h2 class="truncate text-xl text-title">{{ preview?.displayName ?? $t(title) }}</h2>
      </div>

      <UIModalClose @click="handleModalClose" />
    </header>

    <template v-if="isGenerating && GenComp != null">
      <GenComp class="min-h-0 flex-[1_1_0]" />
    </template>
    <template v-else>
      <section
        v-if="preview"
        ref="previewPane"
        v-radar="{ name: 'asset-preview', desc: 'Preview the asset before selecting it' }"
        tabindex="-1"
        class="flex min-h-0 flex-1 flex-col outline-none"
      >
        <div class="min-h-0 flex-1 px-6 pt-5">
          <VisualAssetPreview :key="preview.id" :asset="preview" expanded />
        </div>
        <footer class="flex items-center justify-end gap-3 px-6 py-5">
          <div v-if="results.length > 1" class="mr-auto flex items-center gap-3">
            <UIButton
              v-radar="{
                name: 'previous-asset',
                label: $t({ zh: '上一个素材', en: 'Previous asset' }),
                desc: 'Preview previous asset'
              }"
              shape="square"
              icon="angleLeft"
              type="white"
              :disabled="previewIndex === 0"
              @click="previewId = results[previewIndex - 1].id"
            />
            <span class="tabular-nums text-grey-800">{{ previewIndex + 1 }} / {{ results.length }}</span>
            <UIButton
              v-radar="{
                name: 'next-asset',
                label: $t({ zh: '下一个素材', en: 'Next asset' }),
                desc: 'Preview next asset'
              }"
              shape="square"
              icon="angleLeft"
              class="rotate-180"
              type="white"
              :disabled="previewIndex === results.length - 1"
              @click="previewId = results[previewIndex + 1].id"
            />
          </div>
          <UIButton
            v-radar="{
              name: 'select-preview',
              label: $t(previewAction),
              desc: 'Toggle selection of the whole asset and return to the library'
            }"
            size="large"
            :type="isSelected(preview) ? 'white' : 'primary'"
            @click="togglePreviewSelection(preview)"
          >
            {{ $t(previewAction) }}
          </UIButton>
        </footer>
      </section>
      <div v-show="!preview" class="min-h-0 flex-[1_1_0] flex flex-col">
        <div class="flex-1 overflow-y-auto">
          <header
            class="h-45 w-full flex flex-col items-center justify-center gap-5 bg-center bg-cover bg-no-repeat px-62.5"
            :style="headerStyle"
          >
            <UITextInput
              v-model:value="searchInput"
              class="shadow-brand"
              color="white"
              size="large"
              clearable
              :placeholder="$t({ zh: '搜索', en: 'Search' })"
            >
              <template #prefix><UIIcon type="search" /></template>
            </UITextInput>

            <div class="flex gap-4">
              <UIButton v-for="(r, i) in recommended" :key="i" type="white" size="small" @click="searchInput = $t(r)">
                {{ $t(r) }}
              </UIButton>
            </div>
          </header>

          <main class="flex-[1_1_0] flex flex-col justify-stretch">
            <!-- No right padding here to allow the optional scrollbar. -->
            <div
              v-radar="{
                name: 'asset-list',
                desc: `List of ${entityMessage.en}s containing keyword ${keyword}`
              }"
              class="flex-[1_1_0] flex flex-col gap-5 pt-5 pl-6"
            >
              <div class="flex justify-between">
                <UIChipRadioGroup v-model:value="librarySource">
                  <UIChipRadio value="public">{{ $t({ zh: '公开素材库', en: 'Public library' }) }}</UIChipRadio>
                  <UIChipRadio value="personal">{{ $t({ zh: '我的素材库', en: 'My library' }) }}</UIChipRadio>
                </UIChipRadioGroup>
              </div>
              <ListResultWrapper :query-ret="queryRet" :height="436" :empty-message="getAssetListEmptyMessage(keyword)">
                <template v-if="gen != null && librarySource === 'public'" #empty>
                  <div class="mx-auto h-109 flex flex-col items-center gap-6 pt-10">
                    <div class="text-grey-700">
                      {{
                        $t({
                          en: 'No assets found. You can generate one with AI.',
                          zh: '没找到素材。可以用 AI 生成一个。'
                        })
                      }}
                    </div>
                    <SpriteSettingsInput
                      v-if="gen instanceof SpriteGen"
                      class="w-146!"
                      :gen="gen"
                      :description-placeholder="keyword"
                      @submit="handleGenStart"
                    />
                    <BackdropSettingsInput
                      v-else-if="gen instanceof BackdropGen"
                      class="w-146!"
                      :gen="gen"
                      :project="project"
                      :description-placeholder="keyword"
                      @submit="handleGenStart"
                    />
                  </div>
                </template>
                <template #default="slotProps">
                  <div class="h-109">
                    <ul class="flex flex-wrap content-start gap-2">
                      <li v-for="asset in slotProps.data.data" :key="asset.id" class="group relative">
                        <ItemComponent :asset="asset" :selected="isSelected(asset)" @click="handleAssetClick(asset)" />
                        <UIButton
                          v-if="asset.type !== AssetType.Sound"
                          v-radar="{
                            name: 'preview-asset',
                            label: $t({ zh: `预览${asset.displayName}`, en: `Preview ${asset.displayName}` }),
                            desc: 'Inspect before selecting the asset'
                          }"
                          class="absolute! top-1.5 left-1.5 opacity-100 shadow-sm [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                          type="white"
                          icon="eye"
                          shape="circle"
                          :title="$t({ zh: '预览', en: 'Preview' })"
                          @click="openPreview(asset, $event)"
                        />
                      </li>
                    </ul>
                    <UIPagination
                      v-show="pageTotal > 1"
                      v-model:current="page"
                      class="mt-9 mb-3 justify-center"
                      :total="pageTotal"
                    />
                    <div v-if="shouldShowGenSuggestion" class="flex flex-col items-center gap-5 py-11">
                      <div class="text-xl text-grey-700">
                        {{
                          $t({
                            en: 'Can’t find the right asset? Try generating one with AI.',
                            zh: '还没找到合适的素材？可以试试 AI 生成。'
                          })
                        }}
                      </div>
                      <UIButton size="large" @click="handleGenStart">
                        <template #icon>
                          <!-- eslint-disable-next-line vue/no-v-html -->
                          <div class="h-4.5 w-4.5" v-html="genAssetIcon"></div>
                        </template>
                        {{ $t({ en: 'Generate asset', zh: '生成素材' }) }}
                      </UIButton>
                    </div>
                  </div>
                </template>
              </ListResultWrapper>
            </div>
          </main>
        </div>
        <footer class="flex items-center justify-end gap-xl px-6 py-5">
          <UIButton
            v-if="shareTarget"
            v-radar="{ name: 'share-library-asset', desc: 'Share a personal asset or view its review status' }"
            type="white"
            icon="share"
            class="mr-auto"
            @click="handleShare"
          >
            {{
              state[submissionId(shareTarget)]?.status && state[submissionId(shareTarget)].status !== 'private'
                ? $t({ zh: '分享设置', en: 'Sharing settings' })
                : $t({ zh: '分享素材', en: 'Share asset' })
            }}
          </UIButton>
          <span v-show="selected.length > 0">
            {{
              $t({
                en: `${selected.length} ${entityMessage.en}${selected.length > 1 ? 's' : ''} selected`,
                zh: `已选中 ${selected.length} 个${entityMessage.zh}`
              })
            }}
          </span>
          <UIButton
            v-radar="{
              name: 'confirm-button',
              label: $t({ en: 'Add', zh: '添加' }),
              desc: 'Add the selected assets to the project'
            }"
            size="large"
            :disabled="selected.length === 0"
            :loading="handleConfirm.isLoading.value"
            @click="handleConfirm.fn"
          >
            {{ $t({ en: 'Add', zh: '添加' }) }}
          </UIButton>
        </footer>
      </div>
    </template>
  </UIModalDialog>
</template>
