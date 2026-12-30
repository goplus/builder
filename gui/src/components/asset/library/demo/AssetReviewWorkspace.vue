<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from '@/utils/i18n'
import { usePageTitle } from '@/utils/utils'
import { AssetType } from '@/apis/asset'
import { humanizeAssetType } from '@/models/game/common/asset'
import { UIIcon, UISelect, UISelectOption, UITextInput, useMessage } from '@/components/ui'
import { useDemoLibrary } from './library'
import { type ReviewEntry, type Status, samples, statusLabels, review } from './model'
import ReviewDetail from './ReviewDetail.vue'

const props = defineProps<{ reviewer: string }>()
const { t } = useI18n()
usePageTitle({ zh: '素材审核', en: 'Asset review' })
const message = useMessage()
const { state, store } = useDemoLibrary()
const tabs = {
  todo: { zh: '待处理', en: 'Pending' },
  listed: { zh: '已收录', en: 'Listed' },
  skipped: { zh: '未收录', en: 'Unlisted' },
  returned: { zh: '已退回', en: 'Returned' }
}
type Tab = keyof typeof tabs
const tab = ref<Tab>('todo')
const type = ref<AssetType | 'all'>('all')
const keyword = ref('')
const selectedId = ref<string | null>(null)
const groups = computed(() => {
  const groups: Record<Tab, typeof samples> = { todo: [], listed: [], skipped: [], returned: [] }
  const query = keyword.value.toLowerCase().trim()
  for (const item of samples) {
    const status = state.value[item.id].status
    if (status === 'invalid' || status === 'private') continue
    if (type.value !== 'all' && type.value !== item.type) continue
    if (
      ![item.name.zh, item.name.en, item.owner, ...item.tags.map((tag) => t(tag))].some((s) =>
        s.toLowerCase().includes(query)
      )
    )
      continue
    const group = status === 'pending' || status === 'shared' ? 'todo' : status
    groups[group].push(item)
  }
  return groups
})
const items = computed(() => groups.value[tab.value])
const selected = computed(() => items.value.find((item) => item.id === selectedId.value) ?? items.value[0])
// A submission arriving in another tab must not interrupt the current preview.
watch(
  selected,
  (item) => {
    selectedId.value = item?.id ?? null
  },
  { immediate: true }
)
const queueLabel = (status: Status) =>
  status === 'shared' ? t({ zh: '待收录', en: 'Listing review' }) : t(statusLabels[status])
function decide(entry: Omit<ReviewEntry, 'time' | 'reviewer'>, previewed: boolean) {
  const sample = selected.value
  const record = state.value[sample.id]
  const status = review(record.status, entry.decision, previewed)
  if (status === record.status) return
  const history = [{ ...entry, time: Date.now(), reviewer: props.reviewer }, ...record.history]
  const index = items.value.indexOf(sample)
  if (!store(sample.id, { status, history })) {
    message.error(t({ zh: '审核状态已变化，请重新查看。', en: 'The review status changed. Please check it again.' }))
    return
  }
  if (entry.decision === 'allow') {
    selectedId.value = sample.id
    message.success(
      t({ zh: '已允许分享。进入搜索还需确认收录。', en: 'Sharing allowed. Listing still requires your approval.' })
    )
  } else {
    selectedId.value = items.value[index]?.id ?? items.value[0]?.id ?? null
    message.success(`${t(sample.name)} · ${t(statusLabels[status])}`)
  }
}
</script>

<template>
  <section>
    <header class="mb-5 flex items-center justify-between gap-4">
      <div>
        <div class="flex items-center gap-3">
          <h2 class="text-xl font-semibold text-title">{{ $t({ zh: '素材审核', en: 'Asset review' }) }}</h2>
          <span class="rounded-md bg-yellow-100 px-2 py-1 text-xs text-yellow-700">{{
            $t({ zh: '本地演示数据', en: 'Local demo data' })
          }}</span>
        </div>
        <p class="mt-1 text-sm text-grey-800">
          {{
            $t({
              zh: '安全复核决定能否公开分享。每份素材都要经管理员确认收录，才能进入公开搜索。',
              en: 'Safety review controls link sharing. Every asset needs a separate listing decision to appear in public search.'
            })
          }}
        </p>
      </div>
      <a
        v-radar="{ name: 'open-asset-demo', desc: 'Open the creator and visitor demo' }"
        href="/asset-demo"
        class="link-primary font-medium"
        target="_blank"
        rel="noopener"
      >
        {{ $t({ zh: '打开素材库演示 ↗', en: 'Open library demo ↗' }) }}
      </a>
    </header>
    <div class="overflow-hidden rounded-lg border border-grey-400 bg-white">
      <div class="flex flex-wrap items-center gap-3 border-b border-grey-400 px-5">
        <button
          v-for="(label, key) in tabs"
          :key="key"
          v-radar="{
            name: 'review-filter',
            attrs: { status: key },
            label: $t(label),
            desc: 'Filter by review outcome'
          }"
          type="button"
          :aria-pressed="tab === key"
          class="flex h-16 cursor-pointer items-center gap-2 border-0 border-b-2 bg-transparent px-3 font-medium hover:text-primary-700"
          :class="tab === key ? 'border-primary-main text-primary-700' : 'border-transparent text-grey-800'"
          @click="tab = key"
        >
          {{ $t(label) }}
          <span class="rounded-full px-2 py-0.5 text-xs" :class="tab === key ? 'bg-primary-100' : 'bg-grey-300'">{{
            groups[key].length
          }}</span>
        </button>
        <UISelect v-model:value="type" v-radar="{ name: 'asset-type', desc: 'Filter by type' }" class="ml-auto w-36">
          <UISelectOption value="all">{{ $t({ zh: '全部类型', en: 'All types' }) }}</UISelectOption>
          <UISelectOption v-for="kind in AssetType" :key="kind" :value="kind">{{
            $t(humanizeAssetType(kind))
          }}</UISelectOption>
        </UISelect>
        <UITextInput
          v-model:value="keyword"
          v-radar="{ name: 'search-submissions', desc: 'Find by name, owner or tag' }"
          class="w-72"
          clearable
          :placeholder="$t({ zh: '搜索素材、作者或标签', en: 'Search assets, owners or tags' })"
        >
          <template #prefix><UIIcon type="search" class="text-grey-700" /></template>
        </UITextInput>
      </div>
      <div v-if="selected != null" class="flex min-h-124">
        <aside
          class="flex max-h-[max(496px,calc(100dvh-248px))] w-85 flex-none flex-col overflow-y-auto border-r border-grey-400 bg-grey-100"
        >
          <button
            v-for="item in items"
            :key="item.id"
            v-radar="{ name: 'review-item', attrs: { name: $t(item.name) }, desc: 'Inspect this submission' }"
            type="button"
            :aria-pressed="selected === item"
            class="flex w-full shrink-0 cursor-pointer items-center gap-4 border-0 border-b border-l-3 border-b-grey-300 p-4 text-left"
            :class="
              selected === item
                ? 'bg-primary-100 border-l-primary-main'
                : 'bg-transparent border-l-transparent hover:bg-grey-200'
            "
            @click="selectedId = item.id"
          >
            <span
              class="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-grey-400 bg-white"
            >
              <UIIcon v-if="item.type === AssetType.Sound" type="sound" class="size-7 text-primary-600" />
              <img v-else :src="item.frames[0]" alt="" class="w-full [image-rendering:pixelated]" />
            </span>
            <span class="flex min-w-0 flex-1 flex-col gap-2">
              <span class="flex items-center justify-between gap-2">
                <span class="truncate font-medium text-title">{{ $t(item.name) }}</span>
                <span
                  class="shrink-0 text-xs"
                  :class="state[item.id].status === 'pending' ? 'text-yellow-700' : 'text-grey-800'"
                  >{{ queueLabel(state[item.id].status) }}</span
                >
              </span>
              <span class="flex items-center gap-2 text-sm text-grey-800">
                {{ item.owner }} · {{ $t(humanizeAssetType(item.type)) }}
                <span
                  v-if="item.result === 'recommended'"
                  class="rounded bg-purple-100 px-1.5 text-xs text-purple-700"
                  >{{ $t({ zh: 'AI 推荐', en: 'AI pick' }) }}</span
                >
              </span>
            </span>
          </button>
        </aside>
        <ReviewDetail :key="selected.id" :sample="selected" :submission="state[selected.id]" @decide="decide" />
      </div>
      <div v-else class="flex min-h-124 flex-col items-center justify-center gap-3 text-grey-800">
        <UIIcon class="size-10 text-grey-600" :type="keyword !== '' ? 'search' : 'check'" />
        {{
          keyword !== '' || type !== 'all'
            ? $t({ zh: '没有匹配的素材', en: 'No matching assets' })
            : tab === 'todo'
              ? $t({ zh: '所有素材都已处理', en: 'All caught up' })
              : $t({ zh: '暂无素材', en: 'No assets yet' })
        }}
      </div>
    </div>
  </section>
</template>
