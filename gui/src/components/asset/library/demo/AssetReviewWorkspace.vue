<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import dayjs from 'dayjs'
import { useI18n } from '@/utils/i18n'
import { usePageTitle } from '@/utils/utils'
import { AssetType } from '@/apis/asset'
import { humanizeAssetType } from '@/models/game/common/asset'
import {
  UIButton,
  UIChipRadio,
  UIChipRadioGroup,
  UIIcon,
  UIModalDrawer,
  UISelect,
  UISelectOption,
  UITextInput,
  useMessage
} from '@/components/ui'
import { useDemoLibrary } from './library'
import { type ReviewEntry, type Status, type Sample, inReviewQueue, statusLabels, review } from './model'
import AssetThumbnail from './AssetThumbnail.vue'
import ReviewDetail from './ReviewDetail.vue'

const props = defineProps<{ reviewer: string }>()
const { t } = useI18n()
usePageTitle({ zh: '素材审核', en: 'Asset review' })
const message = useMessage()
const { state, store, catalog } = useDemoLibrary()
const tabs = {
  all: { zh: '全部', en: 'All' },
  todo: { zh: '待处理', en: 'Pending' },
  listed: statusLabels.listed,
  skipped: statusLabels.skipped,
  returned: statusLabels.returned
}
const tab = ref<keyof typeof tabs>('all')
const type = ref<AssetType | 'all'>('all')
const keyword = ref('')
const current = shallowRef<{ sample: Sample; status: Status; submittedAt?: number } | null>(null)
const selected = computed(() => current.value?.sample)
const isPending = (status: Status) => status === 'shared' || status === 'pending'
const submissions = computed(() => {
  const query = keyword.value.toLowerCase().trim()
  return catalog.value
    .filter((item) => {
      if (!inReviewQueue(state.value[item.id])) return false
      if (type.value !== 'all' && type.value !== item.type) return false
      return [item.owner, item.name.zh, item.name.en, ...item.tags.flatMap((tag) => [tag.zh, tag.en])].some((value) =>
        value.toLowerCase().includes(query)
      )
    })
    .map((sample) => ({ sample, ...state.value[sample.id] }))
    .sort((a, b) => (b.submittedAt ?? 0) - (a.submittedAt ?? 0))
})
const pendingCount = computed(() => submissions.value.filter((item) => isPending(item.status)).length)
const items = computed(() =>
  submissions.value.filter(
    ({ status }) => tab.value === 'all' || (tab.value === 'todo' ? isPending(status) : tab.value === status)
  )
)
const filtered = computed(() => keyword.value !== '' || type.value !== 'all')
function clearFilters() {
  type.value = 'all'
  keyword.value = ''
}
function close() {
  current.value = null
}

// A decision in another tab invalidates this review, but saving a reference does not.
watch(state, () => {
  const item = current.value
  if (!item) return
  const submission = state.value[item.sample.id]
  if (!inReviewQueue(submission) || submission.status !== item.status || submission.submittedAt !== item.submittedAt) {
    close()
    message.error(
      t({ zh: '审核状态已变化，请重新打开素材。', en: 'The status changed. Reopen the asset to review it.' })
    )
  }
})

function decide(entry: Pick<ReviewEntry, 'decision' | 'reason'>, previewed: boolean) {
  if (!current.value) return
  const { sample, status: previous } = current.value
  const status = review(state.value[sample.id], entry.decision, previewed)
  if (status === previous) return
  const history = [{ ...entry, time: Date.now(), reviewer: props.reviewer }, ...state.value[sample.id].history]
  if (!store(sample.id, { status, history })) return
  close()
  message.success(
    entry.decision === 'allow'
      ? t({ zh: '已允许分享', en: 'Sharing allowed' })
      : `${t(sample.name)} · ${t(statusLabels[status])}`
  )
}
</script>

<template>
  <section>
    <header class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <h2 class="text-xl font-semibold text-title">{{ $t({ zh: '素材审核', en: 'Asset review' }) }}</h2>
        <span class="text-sm text-grey-800">{{ $t({ zh: '本地演示数据', en: 'Local demo data' }) }}</span>
      </div>
      <a
        v-radar="{ name: 'open-library', desc: 'Open my asset library in the editor' }"
        href="/editor/~demo/assets?library=sprite"
        class="inline-flex items-center gap-1 text-primary-700 no-underline hover:underline"
        target="_blank"
        rel="noopener"
      >
        {{ $t({ zh: '查看素材库', en: 'Open library' }) }}<UIIcon type="arrowRightSmall" class="-rotate-45" />
      </a>
    </header>

    <div class="overflow-hidden rounded-lg border border-grey-400 bg-white">
      <div class="flex flex-wrap items-center justify-between gap-x-4 border-b border-grey-300 px-4 tablet:px-5">
        <UIChipRadioGroup v-model:value="tab" class="max-w-full gap-2 overflow-x-auto py-3">
          <UIChipRadio
            v-for="(label, key) in tabs"
            :key="key"
            v-radar="{
              name: 'review-filter',
              attrs: { status: key },
              label: $t(label),
              desc: 'Filter submissions by status'
            }"
            :value="key"
            :aria-pressed="tab === key"
          >
            {{ $t(label) }}<span v-if="key === 'todo'" class="ml-1.5 tabular-nums">{{ pendingCount }}</span>
          </UIChipRadio>
        </UIChipRadioGroup>
        <div class="flex w-full items-center gap-3 py-3 tablet:w-auto">
          <UISelect
            v-model:value="type"
            v-radar="{ name: 'asset-type', desc: 'Filter by type' }"
            class="w-30 shrink-0 tablet:w-35"
          >
            <UISelectOption value="all">{{ $t({ zh: '全部类型', en: 'All types' }) }}</UISelectOption>
            <UISelectOption v-for="kind in AssetType" :key="kind" :value="kind">{{
              $t(humanizeAssetType(kind))
            }}</UISelectOption>
          </UISelect>
          <UITextInput
            v-model:value="keyword"
            v-radar="{ name: 'search-submissions', desc: 'Find by name, creator or tag' }"
            class="min-w-0 flex-1 tablet:w-64"
            clearable
            :placeholder="$t({ zh: '搜索素材、作者或标签', en: 'Search assets, creators or tags' })"
          >
            <template #prefix><UIIcon type="search" class="text-grey-800" /></template>
          </UITextInput>
        </div>
      </div>
      <table v-if="items.length" class="w-full [&_td]:align-middle border-collapse text-left">
        <thead class="bg-grey-200 text-grey-800">
          <tr class="border-b border-grey-300">
            <th class="px-4 py-3 font-medium tablet:w-[24%] tablet:px-5">{{ $t({ zh: '素材', en: 'Asset' }) }}</th>
            <th class="hidden px-3 font-medium tablet:table-cell">{{ $t({ zh: '作者', en: 'Creator' }) }}</th>
            <th class="hidden px-3 font-medium tablet:table-cell">{{ $t({ zh: '类型', en: 'Type' }) }}</th>
            <th class="px-2 font-medium tablet:px-3">{{ $t({ zh: '状态', en: 'Status' }) }}</th>
            <th class="hidden px-3 font-medium tablet:table-cell">{{ $t({ zh: '提交时间', en: 'Submitted' }) }}</th>
            <th class="pr-4 text-right font-medium tablet:pr-14">{{ $t({ zh: '操作', en: 'Action' }) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="{ sample, status, submittedAt } in items"
            :key="sample.id"
            class="group relative border-b border-grey-300 transition-colors duration-150 last:border-b-0 hover:bg-grey-100 focus-within:bg-primary-100"
          >
            <td class="px-4 py-3 tablet:px-5">
              <button
                v-radar="{
                  name: 'review-item',
                  attrs: { name: $t(sample.name) },
                  label: $t(sample.name),
                  desc: 'Open the asset review drawer'
                }"
                type="button"
                class="flex cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left after:absolute after:inset-0"
                @click="current = { sample, status, submittedAt }"
              >
                <AssetThumbnail :sample="sample" class="size-11 tablet:size-14" />
                <span class="flex flex-col gap-1">
                  <span class="font-medium text-title group-hover:text-primary-700">{{ $t(sample.name) }}</span>
                  <span class="text-sm text-grey-800 tablet:hidden">{{ sample.owner }}</span>
                </span>
              </button>
            </td>
            <td class="hidden px-3 tablet:table-cell">{{ sample.owner }}</td>
            <td class="hidden px-3 tablet:table-cell">{{ $t(humanizeAssetType(sample.type)) }}</td>
            <td class="px-2 tablet:px-3">
              <span
                class="inline-flex rounded-sm px-2 py-1 text-sm font-medium"
                :class="{
                  'bg-yellow-100 text-yellow-700': status === 'pending',
                  'bg-primary-100 text-primary-700': status === 'shared',
                  'bg-grey-300 text-grey-900': status === 'skipped' || status === 'returned' || status === 'listed'
                }"
                >{{ $t(statusLabels[status]) }}</span
              >
            </td>
            <td class="hidden px-3 tabular-nums text-grey-800 tablet:table-cell">
              {{ submittedAt ? dayjs(submittedAt).format('YYYY-MM-DD HH:mm') : '—' }}
            </td>
            <td class="pr-4 text-right text-primary-700 group-hover:underline tablet:pr-14">
              {{ isPending(status) ? $t({ zh: '审核', en: 'Review' }) : $t({ zh: '查看', en: 'View' }) }}
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else class="flex min-h-72 flex-col items-center justify-center gap-4 text-grey-800" role="status">
        <UIIcon class="size-10 text-grey-600" :type="filtered ? 'search' : 'check'" />
        {{
          filtered
            ? $t({ zh: '没有匹配的素材', en: 'No matching assets' })
            : tab === 'todo'
              ? $t({ zh: '所有素材都已处理', en: 'All caught up' })
              : $t({ zh: '暂无素材', en: 'No assets yet' })
        }}
        <UIButton
          v-if="filtered"
          v-radar="{ name: 'clear-filters', desc: 'Clear search and asset type' }"
          type="white"
          @click="clearFilters"
          >{{ $t({ zh: '清除筛选', en: 'Clear filters' }) }}</UIButton
        >
      </div>
    </div>
    <UIModalDrawer
      :visible="selected != null"
      :title="selected ? $t(selected.name) : ''"
      :radar="{ name: 'review-drawer', desc: 'Inspect an asset and decide who can find it' }"
      body-class="flex flex-col p-0"
      @update:visible="close"
    >
      <ReviewDetail v-if="selected" :sample="selected" :submission="state[selected.id]" @decide="decide" />
    </UIModalDrawer>
  </section>
</template>
