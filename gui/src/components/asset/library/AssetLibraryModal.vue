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
import { computed, nextTick, ref, shallowReactive, shallowRef, watch, h, useId, useTemplateRef } from 'vue'
import { debounce } from 'lodash'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { useContentSize } from '@/utils/dom'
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
const previewPaneId = useId()
const previewId = ref<string | null>(null)
const results = computed(() => queryRet.data.value?.data ?? [])
const previewIndex = computed(() => results.value.findIndex((asset) => asset.id === previewId.value))
const preview = computed(() => results.value[previewIndex.value])
const viewport = useTemplateRef<HTMLElement>('viewport')
const previewPane = useTemplateRef<HTMLElement>('previewPane')
let previewTrigger: HTMLElement | null = null

function closePreview() {
  previewId.value = null
  previewTrigger?.focus({ preventScroll: true })
  previewTrigger = null
}

function revealPreview(previousTop?: number) {
  const pane = previewPane.value
  const scroller = viewport.value
  if (!pane || !scroller || !previewTrigger) return
  const bounds = scroller.getBoundingClientRect()
  const top = previewTrigger.getBoundingClientRect().top
  // Leave a glimpse of the next row so a full-width preview never looks like the end of the list.
  const bottom = Math.min(pane.getBoundingClientRect().bottom + 32, pane.parentElement!.getBoundingClientRect().bottom)
  // Moving the preview past a lower row would otherwise pull that row out from under the pointer.
  const movement = top - (previousTop ?? top)
  scroller.scrollTop += Math.min(top - bounds.top - 14, Math.max(movement, bottom - bounds.bottom))
}

async function togglePreview(asset: AssetData, event: MouseEvent) {
  if (previewId.value === asset.id) return closePreview()
  previewTrigger = event.currentTarget as HTMLElement
  const previousTop = preview.value ? previewTrigger.getBoundingClientRect().top : undefined
  previewId.value = asset.id
  await nextTick()
  if (previousTop != null) revealPreview(previousTop)
  if (event.detail === 0) previewPane.value?.focus({ preventScroll: true })
}

watch([useContentSize(viewport), useContentSize(previewPane)], () => revealPreview(), { flush: 'post' })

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

function toggleSelection(asset: AssetData) {
  const index = selected.findIndex((a) => a.id === asset.id)
  if (index < 0) selected.push(asset)
  else selected.splice(index, 1)
}

/** If the user is generating an asset. */
const isGenerating = ref(false)

watch([keyword, librarySource, page, isGenerating], () => {
  previewId.value = null
  previewTrigger = null
})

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
    @update:visible="preview ? closePreview() : handleModalClose()"
  >
    <header class="h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <div class="flex min-w-0 items-center gap-xl">
        <UIButton
          v-if="isGenerating"
          class="-rotate-90"
          type="white"
          shape="square"
          icon="arrowAlt"
          @click="handleBackFromGen"
        ></UIButton>
        <h2 class="truncate text-xl text-title">{{ $t(title) }}</h2>
      </div>

      <UIModalClose @click="handleModalClose" />
    </header>

    <template v-if="isGenerating && GenComp != null">
      <GenComp class="min-h-0 flex-[1_1_0]" />
    </template>
    <template v-else>
      <div class="min-h-0 flex-[1_1_0] flex flex-col">
        <div ref="viewport" class="flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]">
          <header
            class="h-32 w-full flex flex-col items-center justify-center gap-5 bg-center bg-cover bg-no-repeat px-6 tablet:h-45"
            :style="headerStyle"
          >
            <UITextInput
              v-model:value="searchInput"
              class="max-w-144 shadow-brand"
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
                  <div class="min-h-109">
                    <!-- Dense placement fills the rest of the active row before the full-width preview. -->
                    <ul
                      class="mr-6 grid grid-flow-row-dense grid-cols-[repeat(auto-fill,140px)] justify-between gap-x-2"
                    >
                      <li
                        v-for="(asset, index) in slotProps.data.data"
                        :key="asset.id"
                        class="group relative mb-2"
                        :class="{ 'preview-origin': preview?.id === asset.id }"
                        :style="{ order: index }"
                      >
                        <ItemComponent
                          :asset="asset"
                          class="[&>button]:z-1"
                          :selected="isSelected(asset)"
                          :button-label="
                            asset.type !== AssetType.Sound
                              ? $t({ zh: `选择${asset.displayName}`, en: `Select ${asset.displayName}` })
                              : null
                          "
                          @click="toggleSelection(asset)"
                        />
                        <UIButton
                          v-if="asset.type !== AssetType.Sound"
                          v-radar="{
                            name: 'preview-asset',
                            label: $t({ zh: `预览${asset.displayName}`, en: `Preview ${asset.displayName}` }),
                            desc: 'Toggle the inline asset preview'
                          }"
                          class="absolute! top-1.5 left-1.5 z-2 shadow-sm"
                          :class="{
                            '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100':
                              !preview
                          }"
                          :type="preview?.id === asset.id ? 'primary' : 'white'"
                          :aria-expanded="preview?.id === asset.id"
                          :aria-controls="preview?.id === asset.id ? previewPaneId : undefined"
                          icon="eye"
                          shape="circle"
                          :title="
                            preview?.id === asset.id
                              ? $t({ zh: '收起预览', en: 'Close preview' })
                              : $t({ zh: '预览', en: 'Preview' })
                          "
                          @click="togglePreview(asset, $event)"
                        />
                      </li>
                      <Transition name="preview">
                        <li
                          v-if="preview"
                          :id="previewPaneId"
                          ref="previewPane"
                          v-radar="{ name: 'asset-preview', desc: 'Preview the asset before selecting it' }"
                          tabindex="-1"
                          class="preview col-span-full outline-none"
                          :style="{ order: previewIndex }"
                        >
                          <div class="overflow-hidden">
                            <div class="relative mt-2 mb-4 rounded-lg border border-grey-400 p-4">
                              <UIButton
                                v-radar="{
                                  name: 'close-preview',
                                  label: $t({ zh: '收起预览', en: 'Close preview' }),
                                  desc: 'Collapse the inline preview'
                                }"
                                class="absolute! top-3 right-3 z-1"
                                type="white"
                                icon="close"
                                shape="circle"
                                @click="closePreview"
                              />
                              <VisualAssetPreview :key="preview.id" :asset="preview" inline />
                            </div>
                          </div>
                        </li>
                      </Transition>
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
        <footer class="flex flex-wrap items-center justify-end gap-2 px-3 py-4 tablet:gap-xl tablet:px-6 tablet:py-5">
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
          <span v-show="selected.length > 0" class="whitespace-nowrap">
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
            class="shrink-0"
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

<style scoped>
.preview-origin::after {
  content: '';
  position: absolute;
  z-index: 1;
  left: 50%;
  bottom: -23px;
  width: 14px;
  height: 14px;
  background: var(--ui-color-grey-100);
  border: 1px solid var(--ui-color-grey-400);
  border-width: 1px 0 0 1px;
  transform: translateX(-50%) rotate(45deg);
  pointer-events: none;
}

.preview {
  display: grid;
  grid-template-rows: 1fr;
}

@media (prefers-reduced-motion: no-preference) {
  .preview-enter-active,
  .preview-leave-active {
    transition:
      grid-template-rows 250ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 250ms ease-out;
  }

  .preview-enter-from,
  .preview-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
  }
}
</style>
