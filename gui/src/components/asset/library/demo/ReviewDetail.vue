<script setup lang="ts">
import { computed, ref } from 'vue'
import dayjs from 'dayjs'
import { AssetType } from '@/apis/asset'
import { humanizeAssetType } from '@/models/game/common/asset'
import { UIButton, UIIcon, UITextInput } from '@/components/ui'
import AssetPreview from './AssetPreview.vue'
import { decisions, statusLabels, type Decision, type ReviewEntry, type Sample, type Submission } from './model'

const props = defineProps<{ sample: Sample; submission: Submission }>()
const emit = defineEmits<{ decide: [entry: Pick<ReviewEntry, 'decision' | 'reason'>, previewed: boolean] }>()
const progress = ref({ seen: 0, total: 0 })
const previewed = computed(() => progress.value.total > 0 && progress.value.seen === progress.value.total)
const reason = ref('')
const negative = ref<Decision | null>(null)
const status = computed(() => props.submission.status)
const positive = computed(() => (status.value === 'pending' ? 'allow' : 'list'))
const action = computed(() => {
  if (status.value === 'listed') return 'delist'
  if (status.value === 'pending') return 'return'
  if (status.value === 'shared') return 'skip'
  return null
})
const instruction = computed(() => {
  if (props.sample.type === AssetType.Sound) return { zh: '请先听完声音', en: 'Listen to the full clip first' }
  const { seen, total } = progress.value
  if (total > 0) return { zh: `已预览 ${seen}/${total}`, en: `Previewed ${seen}/${total}` }
  return { zh: '请先查看大图', en: 'Enlarge the image first' }
})
function cancel() {
  negative.value = null
  reason.value = ''
}
function submit(decision: Decision) {
  emit('decide', { decision, reason: reason.value.trim() }, previewed.value)
}
</script>

<template>
  <article class="flex flex-1 flex-col">
    <div class="flex flex-1 flex-col gap-5 px-5 py-4 tablet:px-6">
      <div class="flex items-center gap-2 text-grey-800">
        {{ sample.owner }} · {{ $t(humanizeAssetType(sample.type)) }}
        <span class="ml-auto font-medium text-title">{{ $t(statusLabels[status]) }}</span>
      </div>
      <AssetPreview :sample="sample" review @progress="(seen, total) => (progress = { seen, total })" />
      <dl class="grid grid-cols-[auto_1fr] items-start gap-x-6 gap-y-4">
        <dt class="text-grey-800">{{ $t({ zh: '自动审查', en: 'File check' }) }}</dt>
        <dd class="flex items-center gap-2">
          <UIIcon type="check" class="text-green-600" />{{
            $t({ zh: '文件完整，格式正确', en: 'Files complete and valid' })
          }}
        </dd>
        <dt class="text-grey-800">{{ $t({ zh: '自动分类', en: 'Suggested tags' }) }}</dt>
        <dd class="flex flex-wrap gap-1.5">
          <span v-for="tag in sample.tags" :key="tag.en" class="rounded-sm bg-grey-300 px-2 py-0.5">{{ $t(tag) }}</span>
        </dd>
        <dt class="text-grey-800">{{ $t({ zh: 'AI 审查', en: 'AI review' }) }}</dt>
        <dd v-if="sample.result === 'uncertain'" class="flex items-start gap-2">
          <UIIcon type="warning" class="mt-0.5 shrink-0 text-yellow-700" />
          {{
            sample.type === AssetType.Sound
              ? $t({ zh: '可能含有人声，请试听确认。', en: 'Check the clip for possible speech.' })
              : $t({ zh: '画面中可能有文字，请查看造型。', en: 'Check the costume for possible text.' })
          }}
        </dd>
        <dd v-else class="flex items-center gap-2">
          <UIIcon type="check" class="text-green-600" />
          {{
            sample.result === 'recommended'
              ? $t({ zh: '未发现风险，建议收录', en: 'No risks detected. Listing recommended.' })
              : $t({ zh: '未发现内容风险', en: 'No content risks detected' })
          }}
        </dd>
      </dl>

      <section v-if="submission.history.length" class="border-t border-grey-400 pt-4">
        <h3 class="mb-3 font-medium text-title">{{ $t({ zh: '审核记录', en: 'Review history' }) }}</h3>
        <div v-for="entry in submission.history" :key="entry.time" class="mb-3 text-sm">
          <div class="flex flex-wrap justify-between gap-1">
            <span>{{ entry.reviewer }} · {{ $t(decisions[entry.decision]) }}</span>
            <time class="tabular-nums text-grey-800">{{ dayjs(entry.time).format('YYYY-MM-DD HH:mm') }}</time>
          </div>
          <p v-if="entry.reason" class="mt-1 break-words text-grey-900">{{ entry.reason }}</p>
        </div>
      </section>
    </div>

    <footer
      v-if="status !== 'returned'"
      class="sticky bottom-0 flex flex-col gap-3 border-t border-grey-400 bg-white px-5 py-4 tablet:px-6"
    >
      <p v-if="status === 'pending'">
        {{
          submission.audience === 'everyone'
            ? $t({ zh: '允许分享后，仍需单独审核收录。', en: 'Public search requires a separate listing decision.' })
            : $t({
                zh: '作者仅通过链接分享，不能收录。',
                en: 'The creator chose link access only. This asset cannot be listed.'
              })
        }}
      </p>
      <p v-else-if="status === 'listed'">
        {{
          $t({
            zh: '取消收录后，分享链接和已有引用仍然有效。',
            en: 'Removing this asset from search keeps existing links and references active.'
          })
        }}
      </p>
      <p v-else>
        {{
          $t({
            zh: '收录后，所有人都能搜到这份素材。',
            en: 'Available by link. Listing makes this asset searchable by everyone.'
          })
        }}
      </p>
      <template v-if="negative">
        <UITextInput
          v-model:value="reason"
          v-radar="{ name: 'review-reason', desc: 'Reason for the review decision' }"
          :maxlength="200"
          :placeholder="
            negative === 'return'
              ? $t({ zh: '请填写给作者的退回原因', en: 'Explain the safety issue to the creator' })
              : $t({ zh: '审核备注（仅管理员可见）', en: 'Review note (admins only)' })
          "
          @keypress.enter="reason.trim() && submit(negative)"
        />
        <div class="flex justify-end gap-3">
          <UIButton v-radar="{ name: 'cancel-decision', desc: 'Cancel this decision' }" type="white" @click="cancel">{{
            $t({ zh: '取消', en: 'Cancel' })
          }}</UIButton>
          <UIButton
            v-radar="{
              name: 'confirm-decision',
              label: $t(decisions[negative]),
              desc: 'Record this decision and reason'
            }"
            :disabled="!reason.trim()"
            @click="submit(negative)"
            >{{ $t(decisions[negative]) }}</UIButton
          >
        </div>
      </template>
      <div v-else class="flex flex-wrap items-center justify-end gap-3">
        <span v-if="status !== 'listed'" class="mr-auto text-sm text-grey-800" aria-live="polite">{{
          previewed ? $t({ zh: '已预览', en: 'Preview complete' }) : $t(instruction)
        }}</span>
        <UIButton
          v-if="action"
          v-radar="{ name: 'decline-button', label: $t(decisions[action]), desc: 'Enter a reason for the decision' }"
          type="white"
          @click="negative = action"
          >{{ $t(decisions[action]) }}</UIButton
        >
        <UIButton
          v-if="status !== 'listed'"
          v-radar="{ name: 'approve-button', label: $t(decisions[positive]), desc: 'Approve the selected asset' }"
          :disabled="!previewed"
          @click="submit(positive)"
          >{{ $t(decisions[positive]) }}</UIButton
        >
      </div>
    </footer>
  </article>
</template>
