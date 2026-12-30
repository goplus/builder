<script setup lang="ts">
import { computed } from 'vue'
import { UIButton, UIIcon } from '@/components/ui'
import CopyButton from '@/components/common/CopyButton.vue'
import AssetPreview from './AssetPreview.vue'
import { type Check, type Role, type Sample, type Submission, isPublic, statusLabels } from './model'

const props = defineProps<{
  sample: Sample
  role: Role
  submission: Submission
  checking: Check | null
}>()
const emit = defineEmits<{
  submit: []
  update: [value: Partial<Submission>]
  open: []
  browse: [source: 'personal' | 'public']
}>()

const status = computed(() => props.submission.status)
const phase = computed(() => (props.checking?.id === props.sample.id ? props.checking.phase : null))
const publicAsset = computed(() => isPublic(status.value))
const link = computed(() => new URL(`/asset-demo?shared=${props.sample.id}`, window.location.origin).href)
const lastReview = computed(() => props.submission.history[0])
</script>

<template>
  <section class="flex min-w-0 flex-1 flex-col gap-6 px-7 py-6">
    <header class="flex items-center gap-3">
      <h2 class="text-2xl text-title">{{ $t(sample.name) }}</h2>
      <span class="text-grey-700">{{ $t({ zh: `作者 · ${sample.owner}`, en: `By ${sample.owner}` }) }}</span>
      <span class="ml-auto font-medium" :class="publicAsset ? 'text-primary-700' : 'text-grey-700'">
        {{ phase != null ? $t({ zh: '检查中', en: 'Checking' }) : $t(statusLabels[status]) }}
      </span>
    </header>
    <div class="flex flex-1 flex-wrap gap-6">
      <AssetPreview :sample="sample" />
      <div class="flex w-[48%] min-w-68 flex-col justify-center gap-5" aria-live="polite">
        <template v-if="role !== 'visitor'">
          <h3 class="text-lg text-title">{{ $t({ zh: '分享检查', en: 'Sharing checks' }) }}</h3>
          <div class="flex items-center justify-between gap-4">
            <span>{{ $t({ zh: '自动审查', en: 'File check' }) }}</span>
            <span v-if="status === 'invalid'" class="text-red-600">{{
              $t({ zh: '缺少造型文件', en: 'Missing costume file' })
            }}</span>
            <span v-else-if="phase === 'files'" class="flex items-center gap-1"
              ><UIIcon type="loading" />{{ $t({ zh: '检查文件和格式', en: 'Checking files' }) }}</span
            >
            <span v-else-if="status === 'private' && phase == null" class="text-grey-700">{{
              $t({ zh: '文件和格式', en: 'Files and format' })
            }}</span>
            <span v-else class="flex items-center gap-1 text-green-600"
              ><UIIcon type="check" />{{ $t({ zh: '文件完整', en: 'Files valid' }) }}</span
            >
          </div>
          <div class="flex items-center justify-between gap-3">
            <span class="shrink-0">{{ $t({ zh: '自动分类', en: 'Auto-tagging' }) }}</span>
            <span v-if="status === 'invalid'" class="text-grey-700">{{ $t({ zh: '未执行', en: 'Skipped' }) }}</span>
            <span v-else-if="phase === 'content'" class="flex items-center gap-1"
              ><UIIcon type="loading" />{{ $t({ zh: '识别标签', en: 'Finding tags' }) }}</span
            >
            <span v-else-if="status === 'private'" class="text-grey-700">{{
              $t({ zh: '类别和标签', en: 'Categories and tags' })
            }}</span>
            <div v-else class="flex flex-wrap gap-1">
              <span
                v-for="tag in sample.tags"
                :key="tag.en"
                class="rounded bg-primary-100 px-2 py-1 text-sm text-primary-700"
                >{{ $t(tag) }}</span
              >
            </div>
          </div>
          <div class="flex items-center justify-between gap-3">
            <span>{{ $t({ zh: 'AI 审查', en: 'AI review' }) }}</span>
            <span v-if="status === 'invalid'" class="text-grey-700">{{ $t({ zh: '未执行', en: 'Skipped' }) }}</span>
            <span v-else-if="phase === 'content'" class="flex items-center gap-1"
              ><UIIcon type="loading" />{{ $t({ zh: '检查内容', en: 'Checking content' }) }}</span
            >
            <span v-else-if="status === 'private'" class="text-grey-700">{{
              $t({ zh: '内容安全', en: 'Content safety' })
            }}</span>
            <span v-else-if="sample.result === 'uncertain'" class="text-yellow-700">{{
              $t({ zh: '存疑，已转人工复核', en: 'Flagged for review' })
            }}</span>
            <span v-else class="flex items-center gap-1 text-green-600"
              ><UIIcon type="check" />{{ $t({ zh: '内容安全', en: 'Safe to share' }) }}</span
            >
          </div>
        </template>
        <template v-else>
          <h3 class="text-lg text-title">{{ $t({ zh: '素材标签', en: 'Asset tags' }) }}</h3>
          <div class="flex flex-wrap gap-2">
            <span v-for="tag in sample.tags" :key="tag.en" class="rounded bg-primary-100 px-2 py-1 text-primary-700">{{
              $t(tag)
            }}</span>
          </div>
        </template>
        <p class="rounded-md bg-grey-200 p-4 text-grey-800">
          <template v-if="status === 'invalid'">{{
            $t({
              zh: '请补全造型文件后再分享。素材仍是私有的。',
              en: 'Add the missing costume before sharing. The asset is still private.'
            })
          }}</template>
          <template v-else-if="status === 'private'">{{
            $t({
              zh: '通过安全检查后，其他人可以通过链接引用。管理员收录后，大家才能搜到它。',
              en: 'After safety checks, anyone with the link can reuse this asset. It appears in search only after a reviewer lists it.'
            })
          }}</template>
          <template v-else-if="status === 'pending'">{{
            $t({
              zh: '复核通过前，只有作者和管理员能看到这份素材。',
              en: 'Only the creator and reviewer can see this asset until it passes review.'
            })
          }}</template>
          <template v-else-if="status === 'returned'">{{
            $t({
              zh: '未通过安全复核。素材仍是私有的。',
              en: 'The asset did not pass safety review and remains private.'
            })
          }}</template>
          <template v-else-if="status === 'listed'">{{
            $t({ zh: '大家可以在公开素材库中搜到这份素材。', en: 'Anyone can find this asset in the public library.' })
          }}</template>
          <template v-else>{{
            $t({
              zh: '可以通过链接引用。公开素材库里还搜不到这份素材。',
              en: 'Anyone with the link can reuse this asset. It is not listed in public search.'
            })
          }}</template>
        </p>
        <p v-if="role === 'creator' && lastReview?.reason" class="break-words text-grey-800">
          {{ $t({ zh: '管理员反馈', en: 'Reviewer feedback' }) }} · {{ lastReview.reason }}
        </p>
      </div>
    </div>
    <footer class="flex min-h-14 flex-wrap items-center justify-end gap-3 border-t border-grey-400 pt-5">
      <template v-if="role === 'creator'">
        <template v-if="publicAsset">
          <div class="mr-auto flex items-center gap-2">
            <span>{{ $t({ zh: '分享链接 · 仅限此浏览器', en: 'Share link · This browser only' }) }}</span>
            <CopyButton :value="link" :label="{ zh: '复制链接', en: 'Copy link' }" />
          </div>
          <UIButton v-radar="{ name: 'open-link', desc: 'Open the shared asset as a visitor' }" @click="emit('open')">
            {{ $t({ zh: '以阿远的身份打开链接', en: 'Open link as visitor' }) }}
          </UIButton>
        </template>
        <UIButton
          v-else-if="status === 'private'"
          v-radar="{ name: 'share-button', desc: 'Start sharing checks' }"
          icon="share"
          :loading="phase != null"
          :disabled="checking != null"
          @click="emit('submit')"
        >
          {{ $t({ zh: '分享素材', en: 'Share asset' }) }}
        </UIButton>
      </template>
      <template v-else-if="role === 'visitor'">
        <UIButton
          v-radar="{ name: 'browse-public', desc: 'Search the public library' }"
          type="neutral"
          @click="emit('browse', 'public')"
          >{{ $t({ zh: '查看公开素材库', en: 'Browse public library' }) }}</UIButton
        >
        <UIButton
          v-if="submission.saved"
          v-radar="{ name: 'browse-personal', desc: 'View the saved reference' }"
          icon="check"
          @click="emit('browse', 'personal')"
          >{{ $t({ zh: '已加入 · 查看我的素材库', en: 'Saved · View my library' }) }}</UIButton
        >
        <UIButton
          v-else
          v-radar="{ name: 'save-reference', desc: 'Save a reference to the shared asset' }"
          @click="emit('update', { saved: true })"
          >{{ $t({ zh: '加入我的素材库', en: 'Add to my library' }) }}</UIButton
        >
      </template>
    </footer>
  </section>
</template>
