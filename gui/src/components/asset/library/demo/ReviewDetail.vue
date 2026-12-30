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
const previewed = ref(false)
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
const instructions = {
  [AssetType.Sprite]: { zh: '请先播放预览。', en: 'Preview this sprite first.' },
  [AssetType.Backdrop]: { zh: '请先查看大图。', en: 'Inspect the full image first.' },
  [AssetType.Sound]: { zh: '请先听完声音。', en: 'Listen to the sound first.' }
}
function submit(decision: Decision) {
  emit('decide', { decision, reason: reason.value.trim() }, previewed.value)
  cancel()
}
function cancel() {
  negative.value = null
  reason.value = ''
}
</script>

<template>
  <article class="flex min-w-0 flex-1 flex-col gap-5 p-6">
    <header class="flex items-center gap-3">
      <h3 class="text-xl font-semibold text-title">{{ $t(sample.name) }}</h3>
      <span class="text-grey-800">{{ sample.owner }} · {{ $t(humanizeAssetType(sample.type)) }}</span>
      <span
        class="ml-auto rounded-md px-3 py-1 text-sm font-medium"
        :class="status === 'pending' ? 'bg-yellow-100 text-yellow-700' : 'bg-primary-100 text-primary-700'"
      >
        {{ $t(statusLabels[status]) }}
      </span>
    </header>
    <div class="flex gap-6">
      <AssetPreview :sample="sample" @previewed="previewed = true" />
      <section class="flex w-[46%] flex-col justify-center gap-5">
        <div>
          <h4 class="mb-2 text-sm text-grey-800">{{ $t({ zh: '自动审查', en: 'File check' }) }}</h4>
          <p class="flex items-center gap-2 text-title">
            <UIIcon type="check" class="text-green-600" />{{
              $t({ zh: '文件完整，格式正确', en: 'Complete files, valid format' })
            }}
          </p>
        </div>
        <div>
          <h4 class="mb-2 text-sm text-grey-800">{{ $t({ zh: '自动分类', en: 'Suggested tags' }) }}</h4>
          <div class="flex flex-wrap gap-2">
            <span v-for="tag in sample.tags" :key="tag.en" class="rounded-md bg-grey-300 px-2 py-1 text-sm">{{
              $t(tag)
            }}</span>
          </div>
        </div>
        <div>
          <h4 class="mb-2 text-sm text-grey-800">{{ $t({ zh: 'AI 审查', en: 'AI review' }) }}</h4>
          <p v-if="sample.result === 'uncertain'" class="flex items-start gap-2 text-yellow-700">
            <UIIcon type="warning" class="mt-0.5 shrink-0" />
            {{
              sample.type === AssetType.Sound
                ? $t({ zh: '无法确定是否包含人声，请试听。', en: 'Possible speech detected. Listen to the clip.' })
                : $t({
                    zh: '无法确定图案中是否包含文字，请查看造型。',
                    en: 'Possible text in the artwork. Inspect the costumes.'
                  })
            }}
          </p>
          <p v-else class="flex items-center gap-2">
            <UIIcon type="check" class="text-green-600" />{{
              $t({ zh: '未发现内容风险', en: 'No content risks detected' })
            }}
          </p>
        </div>
      </section>
    </div>
    <div v-if="submission.history.length" class="flex max-h-32 flex-col gap-2 overflow-y-auto">
      <h4 class="text-sm font-medium text-title">{{ $t({ zh: '审核记录', en: 'Review history' }) }}</h4>
      <p v-for="entry in submission.history" :key="entry.time" class="text-sm text-grey-800 break-words">
        {{ dayjs(entry.time).format('MM-DD HH:mm') }} · {{ entry.reviewer }} · {{ $t(decisions[entry.decision]) }}
        <span v-if="entry.reason"> · {{ entry.reason }}</span>
      </p>
    </div>
    <footer class="mt-auto flex flex-col gap-4 border-t border-grey-400 pt-4">
      <p v-if="status === 'pending'" class="text-grey-800">
        {{
          $t({
            zh: '当前仍为私有。允许分享后，其他人可以通过链接引用，公开搜索仍不可见。',
            en: 'Currently private. Allowing sharing enables reuse by link only.'
          })
        }}
      </p>
      <p v-else-if="status === 'listed'" class="text-grey-800">
        {{
          $t({
            zh: '取消收录会从公开搜索中移除素材，已有引用和分享链接继续有效。',
            en: 'Removing this asset from search keeps existing references and share links active.'
          })
        }}
      </p>
      <p v-else-if="status !== 'returned'" class="text-grey-800">
        {{
          $t({
            zh: '已允许链接引用。确认收录后，所有人都可以在公开素材库里搜到它。',
            en: 'Available by link. Listing makes this asset searchable by everyone.'
          })
        }}
      </p>
      <template v-if="negative != null">
        <UITextInput
          v-model:value="reason"
          v-radar="{ name: 'review-reason', desc: 'Feedback visible to the creator' }"
          :maxlength="200"
          :placeholder="$t({ zh: '填写给作者的原因', en: 'Explain your decision to the creator' })"
        />
        <div class="flex justify-end gap-3">
          <UIButton
            v-radar="{ name: 'cancel-decision', desc: 'Cancel this decision' }"
            type="neutral"
            @click="cancel"
            >{{ $t({ zh: '取消', en: 'Cancel' }) }}</UIButton
          >
          <UIButton
            v-radar="{ name: 'confirm-decision', desc: 'Record this decision and reason' }"
            :disabled="!reason.trim()"
            @click="submit(negative)"
          >
            {{ $t(decisions[negative]) }}
          </UIButton>
        </div>
      </template>
      <div v-else-if="status !== 'returned'" class="flex items-center justify-end gap-3">
        <span v-if="status !== 'listed'" class="mr-auto text-sm text-grey-800" aria-live="polite">
          {{ previewed ? $t({ zh: '已预览', en: 'Preview complete' }) : $t(instructions[sample.type]) }}
        </span>
        <UIButton
          v-if="action != null"
          v-radar="{ name: 'decline-button', label: $t(decisions[action]), desc: 'Enter the reason for this decision' }"
          type="white"
          @click="negative = action"
          >{{ $t(decisions[action]) }}</UIButton
        >
        <UIButton
          v-if="status !== 'listed'"
          v-radar="{ name: 'approve-button', label: $t(decisions[positive]), desc: 'Approve the selected asset' }"
          icon="check"
          :disabled="!previewed"
          @click="submit(positive)"
        >
          {{ $t(decisions[positive]) }}
        </UIButton>
      </div>
    </footer>
  </article>
</template>
