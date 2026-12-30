<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { type AssetType } from '@/apis/asset'
import { UIButton, UIIcon, UILoading, UIModalDialog, UIModalClose } from '@/components/ui'
import CopyButton from '@/components/common/CopyButton.vue'
import AssetPreview from './AssetPreview.vue'
import { useDemoLibrary } from './library'
import { useSignedIn } from '@/stores/user'
import { isPublic, statusLabels } from './model'

const props = defineProps<{ visible: boolean; id: string; visitor?: boolean; submitOnOpen?: boolean }>()
const emit = defineEmits<{ cancelled: []; resolved: [result: { type: AssetType; source: 'personal' | 'public' }] }>()
const { state, catalog, ready, store, submit } = useDemoLibrary()
const signedIn = useSignedIn()
const viewer = computed(() => signedIn.username ?? 'guest')
const loading = ref(true)
const record = computed(() => state.value[props.id])
const sample = computed(() =>
  catalog.value.find((s) => s.id === props.id && (!props.visitor || isPublic(record.value.status)))
)
const link = new URL('/editor/~demo/assets', window.location.origin)
link.searchParams.set('asset', props.id)
const phase = ref<'files' | 'content' | null>(null)
let timer: number
function start() {
  const item = sample.value
  if (!item || phase.value || record.value.status !== 'private') return
  phase.value = 'files'
  const finish = () => {
    submit(item)
    phase.value = null
  }
  timer = window.setTimeout(() => {
    if (item.result === 'incomplete') return finish()
    phase.value = 'content'
    timer = window.setTimeout(finish, 900)
  }, 600)
}
onMounted(async () => {
  await ready
  loading.value = false
  if (props.submitOnOpen) start()
})
onUnmounted(() => window.clearTimeout(timer))
</script>

<template>
  <UIModalDialog
    :visible="visible"
    :mask-closable="!phase"
    :close-on-esc="!phase"
    :radar="{ name: 'asset-share', desc: 'Share or reuse a library asset' }"
    size="small"
    @update:visible="emit('cancelled')"
  >
    <header class="flex h-14 items-center justify-between gap-3 border-b border-grey-400 px-6">
      <h2 class="truncate text-xl text-title">
        {{ visitor ? $t({ zh: '分享的素材', en: 'Shared asset' }) : $t({ zh: '分享素材', en: 'Share asset' }) }}
      </h2>
      <UIModalClose v-if="!phase" @click="emit('cancelled')" />
    </header>
    <UILoading v-if="loading" class="my-16" />
    <section v-else-if="sample" class="flex flex-col gap-4 p-6">
      <div class="flex items-center gap-3">
        <h3 class="truncate text-lg font-medium text-title">{{ $t(sample.name) }}</h3>
        <span class="ml-auto shrink-0 text-grey-800">{{
          visitor ? sample.owner : phase ? $t({ zh: '检查中', en: 'Checking' }) : $t(statusLabels[record.status])
        }}</span>
      </div>
      <AssetPreview :sample="sample" />
      <div aria-live="polite">
        <p v-if="phase === 'files'">{{ $t({ zh: '正在检查文件…', en: 'Checking files…' }) }}</p>
        <p v-else-if="phase === 'content'">
          {{ $t({ zh: '正在分类并检查内容…', en: 'Suggesting tags and checking content…' }) }}
        </p>
        <p v-else-if="record.status === 'private'">
          {{
            $t({
              zh: '检查通过后，拿到链接的人可以使用。收录后才能公开搜索。',
              en: 'Once checked, this asset can be used by link. A reviewer decides whether to list it in search.'
            })
          }}
        </p>
        <p v-else-if="record.status === 'invalid'">
          {{ $t({ zh: '缺少造型文件，补全后才能分享。', en: 'Add the missing costume before sharing.' }) }}
        </p>
        <p v-else-if="record.status === 'pending'">
          {{ $t({ zh: '管理员复核通过后才能分享。', en: 'Sharing is on hold until a reviewer checks the asset.' }) }}
        </p>
        <p v-else-if="record.status === 'returned'">
          {{ $t({ zh: '未通过安全复核，仍为私有。', en: 'The asset remains private after review.' }) }}
        </p>
        <div v-else class="flex items-center gap-2">
          <UIIcon :type="record.status === 'listed' ? 'search' : 'share'" class="text-primary-700" />
          {{
            record.status === 'listed'
              ? $t({ zh: '公开素材库可搜索', en: 'Listed in public search' })
              : $t({ zh: '仅通过链接分享', en: 'Available by link only' })
          }}
        </div>
        <p v-if="!visitor && record.history[0]?.reason" class="mt-2 break-words text-grey-800">
          {{ $t({ zh: '管理员反馈', en: 'Reviewer feedback' }) }} · {{ record.history[0].reason }}
        </p>
      </div>
      <footer v-if="visitor" class="flex flex-wrap justify-end gap-3">
        <UIButton
          v-radar="{ name: 'browse-public', desc: 'Search the public library' }"
          type="white"
          @click="emit('resolved', { type: sample.type, source: 'public' })"
          >{{ $t({ zh: '查看公开素材库', en: 'Browse public library' }) }}</UIButton
        >
        <UIButton
          v-if="record.savedBy?.includes(viewer)"
          v-radar="{ name: 'browse-personal', desc: 'View the saved reference' }"
          icon="check"
          @click="emit('resolved', { type: sample.type, source: 'personal' })"
          >{{ $t({ zh: '查看我的素材库', en: 'View my library' }) }}</UIButton
        >
        <UIButton
          v-else
          v-radar="{ name: 'save-reference', desc: 'Save an asset reference' }"
          icon="plus"
          @click="store(id, { savedBy: [...(record.savedBy ?? []), viewer] })"
          >{{ $t({ zh: '加入我的素材库', en: 'Add to my library' }) }}</UIButton
        >
      </footer>
      <footer v-else-if="isPublic(record.status)" class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          {{ $t({ zh: '链接仅限此浏览器', en: 'This browser only' }) }}
          <CopyButton :value="link.href" :label="{ zh: '复制链接', en: 'Copy link' }" />
        </div>
        <a
          v-radar="{ name: 'open-link', desc: 'Open the shared asset' }"
          class="link-primary"
          :href="link.href"
          target="_blank"
          rel="noopener"
          >{{ $t({ zh: '打开分享链接', en: 'Open share link' }) }}</a
        >
      </footer>
      <UIButton
        v-else-if="record.status === 'private'"
        v-radar="{ name: 'share-button', desc: 'Start sharing checks' }"
        icon="share"
        class="self-end"
        :loading="phase != null"
        @click="start"
        >{{ $t({ zh: '分享素材', en: 'Share asset' }) }}</UIButton
      >
    </section>
    <p v-else class="px-6 py-16 text-center">
      {{ $t({ zh: '这份素材暂时无法分享。', en: 'This asset is unavailable.' }) }}
    </p>
  </UIModalDialog>
</template>
