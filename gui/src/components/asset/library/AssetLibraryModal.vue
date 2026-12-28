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
import { computed, ref, shallowReactive, shallowRef, watch, h } from 'vue'
import { debounce } from 'lodash'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { useWatchResult } from '@/utils/utils'
import { useQuery } from '@/utils/query'
import { useEnsureSignedIn } from '@/utils/user'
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
  useConfirmDialog
} from '@/components/ui'
import ListResultWrapper from '@/components/common/ListResultWrapper.vue'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import SpriteSettingsInput from '@/components/asset/gen/sprite/SpriteSettingsInput.vue'
import BackdropSettingsInput from '@/components/asset/gen/backdrop/BackdropSettingsInput.vue'
import SpriteGenPhaseSettings from '../gen/sprite/SpriteGenPhaseSettings.vue'
import BackdropGenComp from '../gen/backdrop/BackdropGen.vue'
import { useBackdropGenDraft } from '../gen/backdrop/draft'
import { initBackdropGen, initSpriteGen, useCollapseTarget, type GenHelpers } from '../gen/modal'
import { getAssetListEmptyMessage } from './empty-message'
import SoundItem from './SoundItem.vue'
import SpriteItem from './SpriteItem.vue'
import BackdropItem from './BackdropItem.vue'
import { assetListLoadError } from './messages'

import genAssetIcon from './gen-asset.svg?raw'
import spriteBanner from './asset-library-sprite-banner.png'
import backdropBanner from './asset-library-backdrop-banner.png'
import soundBanner from './asset-library-sound-banner.png'

const props = defineProps<{
  type: AssetType
  visible: boolean
  project: GameProject
  helpers: GenHelpers
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [result: { models: AssetModel[]; generated: boolean }]
}>()

const i18n = useI18n()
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
const { genState } = useGameEditorState()
const genVersion = ref(0)
function resetGen() {
  genVersion.value++
}

const gen = useWatchResult(
  () => [props.type, props.project, genVersion.value] as const, // depend on genVersion so that it resets when genVersion changes
  ([type, project], onCleanup) => {
    if (type === AssetType.Sprite) return initSpriteGen(project, onCleanup)
    if (type === AssetType.Backdrop) return initBackdropGen(genState, props.helpers, onCleanup)
    if (type === AssetType.Sound) return null
    throw new Error(`Unsupported asset type: ${type}`)
  }
)

const backdropGenDraft = useBackdropGenDraft(() => (gen.value instanceof BackdropGen ? gen.value : null))

/** The generation that goes on in the project after the modal is closed, if any. */
const persistedGen = computed(() => {
  const g = gen.value
  return g instanceof BackdropGen && props.helpers.isPersisted(g) ? g : null
})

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

const recommended = computed(() => searchRecommendations[props.type])
const librarySource = ref<'public' | 'personal'>('public')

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
    const params = {
      pageSize,
      pageIndex: page.value,
      type: props.type,
      keyword: keyword.value
    }
    if (librarySource.value === 'personal') return listSignedInUserAssets(params)
    return listAssets({ ...params, visibility: Visibility.Public })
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
    if (persistedGen.value == null) {
      await confirm({
        title: i18n.t({ zh: '返回素材库', en: 'Return to asset library' }),
        content: i18n.t({
          zh: '当前内容不会被保存，确定要返回吗？',
          en: 'Current progress will not be saved. Are you sure to return?'
        }),
        confirmText: i18n.t({ en: 'Return', zh: '返回' })
      })
    }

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
        draft: backdropGenDraft.value!,
        collapsible: persistedGen.value != null,
        descriptionPlaceholder: keyword.value.trim(),
        onCollapse: handleModalClose,
        onResolved: handleGenResolved
      })
  }
  return null
})

const confirm = useConfirmDialog()

const modalRef = ref<InstanceType<typeof UIModalDialog> | null>(null)
const setCollapseTarget = useCollapseTarget(modalRef, () => props.helpers)

const handleModalClose = useMessageHandle(
  async () => {
    if (gen.value == null || !isGenerating.value) {
      emit('cancelled')
      return
    }
    if (persistedGen.value != null) {
      await setCollapseTarget(props.type, persistedGen.value)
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
    ref="modalRef"
    :radar="{ name: 'asset-library-modal', desc: `Modal for choosing ${entityMessage.en}s from the asset library` }"
    style="width: 1076px; height: 800px"
    :visible="visible"
    mask-closable
    @update:visible="handleModalClose"
  >
    <header class="h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <div class="flex items-center gap-xl">
        <UIButton
          v-if="isGenerating"
          class="-rotate-90"
          type="white"
          shape="square"
          icon="arrowAlt"
          @click="handleBackFromGen"
        ></UIButton>
        <h2 class="text-xl text-title">{{ $t(title) }}</h2>
      </div>

      <UIModalClose @click="handleModalClose" />
    </header>

    <template v-if="isGenerating && GenComp != null">
      <GenComp class="min-h-0 flex-[1_1_0]" />
    </template>
    <template v-else>
      <div class="min-h-0 flex-[1_1_0] flex flex-col">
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
                      v-else-if="gen instanceof BackdropGen && backdropGenDraft != null"
                      class="w-146!"
                      :gen="gen"
                      :draft="backdropGenDraft"
                      :description-placeholder="keyword"
                      @submit="handleGenStart"
                    />
                  </div>
                </template>
                <template #default="slotProps">
                  <div class="h-109">
                    <ul class="flex flex-wrap content-start gap-2">
                      <ItemComponent
                        v-for="asset in slotProps.data.data"
                        :key="asset.id"
                        :asset="asset"
                        :selected="isSelected(asset)"
                        @click="handleAssetClick(asset)"
                      />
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
