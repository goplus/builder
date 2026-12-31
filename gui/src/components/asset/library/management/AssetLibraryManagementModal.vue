<script lang="ts" setup>
import { debounce } from 'lodash'
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { listSignedInUserAssets, AssetType, type AssetData, Visibility, updateAsset, deleteAsset } from '@/apis/asset'
import { useSignedIn } from '@/stores/user'
import { humanizeAssetType } from '@/models/game/common/asset'
import {
  UIButton,
  UITextInput,
  UIIcon,
  UIPagination,
  UISearchableDialog,
  useModal,
  useConfirmDialog,
  useMessage
} from '@/components/ui'
import ListResultWrapper from '@/components/common/ListResultWrapper.vue'
import AssetShareModal from '../demo/AssetShareModal.vue'
import { localOwnerName, registerAsset, submissionId, useDemoLibrary } from '../demo/library'
import { canUseLink, search, toAsset } from '../demo/model'
import { getAssetListEmptyMessage } from '../empty-message'
import SoundItem from './SoundItem.vue'
import SpriteItem from './SpriteItem.vue'
import BackdropItem from './BackdropItem.vue'
import CornerMenu from './AssetItemCornerMenu.vue'
import AssetEditModal from './AssetEditModal.vue'
import VisibilityIcon from './VisibilityIcon.vue'
import { assetListLoadError } from '../messages'

const props = defineProps<{
  type: AssetType
  local?: boolean
  visible: boolean
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const ItemComponent = computed(
  () =>
    ({
      [AssetType.Sound]: SoundItem,
      [AssetType.Sprite]: SpriteItem,
      [AssetType.Backdrop]: BackdropItem
    })[props.type]
)

const entityMessage = computed(() => humanizeAssetType(props.type))

const i18n = useI18n()
const signedIn = useSignedIn()
const canManageAssets = computed(() => !props.local && signedIn.user?.capabilities.canManageAssets === true)
const localOwner = props.local ? localOwnerName() : undefined
const { catalog, state } = useDemoLibrary()
const searchInput = ref('')
const keyword = ref('')

// do search (with a delay) when search-input changed
watch(
  searchInput,
  debounce(() => {
    keyword.value = searchInput.value
  }, 500)
)

const page = shallowRef(1)
const pageSize = 28 // 7 * 4
const pageTotal = computed(() => Math.ceil((queryRet.data.value?.total ?? 0) / pageSize))

watch(keyword, () => (page.value = 1))

const queryRet = useQuery({
  queryFn: () => {
    if (localOwner != null) {
      const offset = (page.value - 1) * pageSize
      const matches = search(state.value, 'personal', keyword.value, props.type, catalog.value, localOwner).filter(
        (sample) => sample.owner === localOwner
      )
      const data = matches.slice(offset, offset + pageSize).map((sample) => toAsset(sample, i18n.t(sample.name)))
      return Promise.resolve({ data, total: matches.length })
    }
    return listSignedInUserAssets({
      pageSize,
      pageIndex: page.value,
      type: props.type,
      keyword: keyword.value,
      orderBy: 'displayName'
    })
  },
  failureSummaryMessage: assetListLoadError
})

function handleSearch() {
  keyword.value = searchInput.value
}

const selectedId = ref<string | null>(null)

watch([keyword, page], () => (selectedId.value = null))

const openShare = useModal(AssetShareModal)
const selectedAsset = computed(() => {
  if (queryRet.isLoading.value || queryRet.error.value != null) return null
  const owner = localOwner ?? signedIn.username
  return queryRet.data.value?.data.find((asset) => asset.id === selectedId.value && asset.owner === owner) ?? null
})
const shareLabel = computed(() => {
  const status = selectedAsset.value == null ? null : state.value[submissionId(selectedAsset.value)]?.status
  return status != null && status !== 'private'
    ? { zh: '分享设置', en: 'Sharing settings' }
    : { zh: '分享素材', en: 'Share asset' }
})
const handleShare = useMessageHandle(
  async () => {
    if (!selectedAsset.value) return
    await openShare({ id: await registerAsset(selectedAsset.value) })
  },
  { zh: '无法打开分享设置', en: 'Failed to open sharing settings' }
)

const m = useMessage()
const confirm = useConfirmDialog()

const handlePublish = useMessageHandle(
  async ({ id }: AssetData) => {
    await m.withLoading(
      updateAsset(id, { visibility: Visibility.Public }),
      i18n.t({ en: 'Making asset public', zh: '设置为公开中' })
    )
    queryRet.refetch()
  },
  {
    en: 'Failed to make asset public',
    zh: '设置为公开失败'
  }
).fn

const handleUnpublish = useMessageHandle(
  async ({ id }: AssetData) => {
    await m.withLoading(
      updateAsset(id, { visibility: Visibility.Private }),
      i18n.t({ en: 'Making asset private', zh: '设置为私有中' })
    )
    queryRet.refetch()
  },
  {
    en: 'Failed to make asset private',
    zh: '设置为私有失败'
  }
).fn

const invokeEditModal = useModal(AssetEditModal)

const handleEdit = useMessageHandle(
  async (asset: AssetData) => {
    await invokeEditModal({ asset })
    queryRet.refetch()
  },
  {
    en: 'Failed to edit asset',
    zh: '编辑素材失败'
  }
).fn

const handleRemove = useMessageHandle(
  async ({ id, displayName }: AssetData) => {
    await confirm({
      type: 'warning',
      title: i18n.t({
        en: `Remove ${entityMessage.value.en}`,
        zh: `删除${entityMessage.value.zh}`
      }),
      content: i18n.t({
        en: `Are you sure to remove ${displayName}?`,
        zh: `确定要删除 ${displayName} 吗？`
      })
    })
    await m.withLoading(deleteAsset(id), i18n.t({ en: 'Removing asset', zh: '删除素材中' }))
    queryRet.refetch()
  },
  {
    en: 'Failed to remove asset',
    zh: '删除素材失败'
  }
).fn
</script>

<template>
  <UISearchableDialog
    :radar="{ name: 'asset-library-management-modal', desc: 'Modal for managing assets in the library' }"
    style="width: 1076px"
    :visible="props.visible"
    :title="$t({ en: `Manage ${entityMessage.en}s`, zh: `管理${entityMessage.zh}` })"
    @update:visible="emit('cancelled')"
  >
    <template #input>
      <UITextInput
        v-model:value="searchInput"
        v-radar="{ name: 'search-input', desc: 'Input to search library assets' }"
        class="w-28 tablet:w-80"
        clearable
        :placeholder="$t({ en: 'Search', zh: '搜索' })"
        @keypress.enter="handleSearch"
      >
        <template #prefix><UIIcon class="text-grey-700" type="search" /></template>
      </UITextInput>
      <UIButton
        v-radar="{ name: 'share-library-asset', label: $t(shareLabel), desc: 'Manage access to this asset' }"
        class="ml-3 shrink-0"
        :title="$t(shareLabel)"
        icon="share"
        :disabled="selectedAsset == null || handleShare.isLoading.value"
        @click="handleShare.fn"
      >
        <span class="hidden tablet:inline">{{ $t(shareLabel) }}</span>
      </UIButton>
    </template>
    <main class="px-4 py-5 tablet:px-6">
      <!-- Keep the list height stable while searching and allow extra rows on narrow screens. -->
      <div class="-m-1.5 h-[min(596px,100dvh-176px)] overflow-y-auto p-1.5">
        <ListResultWrapper v-slot="slotProps" :query-ret="queryRet" :empty-message="getAssetListEmptyMessage(keyword)">
          <ul class="grid grid-cols-[repeat(auto-fill,140px)] justify-around gap-2 tablet:justify-between">
            <ItemComponent
              v-for="asset in slotProps.data.data"
              :key="asset.id"
              :asset="asset"
              :class="{ '[&>button]:z-1': asset.type !== AssetType.Sound && !canManageAssets }"
              :selected="selectedId === asset.id"
              :button-label="$t({ zh: `选择${asset.displayName}`, en: `Select ${asset.displayName}` })"
              @click="selectedId = asset.id"
            >
              <VisibilityIcon v-if="canManageAssets" :visibility="asset.visibility" />
              <UIIcon
                v-else-if="canUseLink(state[submissionId(asset)]?.status)"
                type="share"
                class="absolute top-2 left-2 z-2 size-4 text-primary-main"
                :title="$t({ zh: '已分享', en: 'Shared' })"
              />
              <CornerMenu
                v-if="canManageAssets && selectedAsset?.id === asset.id"
                :asset="asset"
                @publish="handlePublish(asset)"
                @unpublish="handleUnpublish(asset)"
                @edit="handleEdit(asset)"
                @remove="handleRemove(asset)"
              />
            </ItemComponent>
          </ul>
        </ListResultWrapper>
      </div>
      <UIPagination v-show="pageTotal > 1" v-model:current="page" class="mt-9 justify-center" :total="pageTotal" />
    </main>
  </UISearchableDialog>
</template>
