<script setup lang="ts">
import { computed } from 'vue'
import { UITooltip } from '@/components/ui'
import { SavingState } from '../editing'
import { Exception } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import offlineSvg from '../../game/navbar/icons/offline.svg?raw'
import savingSvg from '../../game/navbar/icons/saving.svg?raw'
import failedToSaveSvg from '../../game/navbar/icons/failed-to-save.svg?raw'
import cloudCheckSvg from '../../game/navbar/icons/cloud-check.svg?raw'

const props = defineProps<{
  conflict?: Exception | null
  saving: { state: SavingState; error?: unknown } | null
}>()

const i18n = useI18n()
const { isOnline } = useNetwork()

const icon = computed(() => {
  if (!isOnline.value) return { svg: offlineSvg, desc: { en: 'No internet connection', zh: '无网络连接' } }
  if (props.conflict != null) {
    return {
      svg: failedToSaveSvg,
      desc: {
        en: 'Auto-save paused. Export your draft before reopening the cloud version.',
        zh: '自动保存已暂停。请先导出草稿，再重新打开云端版本。'
      }
    }
  }
  switch (props.saving?.state ?? SavingState.Completed) {
    case SavingState.Pending:
      return { svg: savingSvg, stateClass: 'pending', desc: { en: 'Pending save', zh: '待保存' } }
    case SavingState.InProgress:
      return { svg: savingSvg, stateClass: 'saving', desc: { en: 'Saving', zh: '保存中' } }
    case SavingState.Completed:
      return { svg: cloudCheckSvg, desc: { en: 'Saved', zh: '已保存' } }
    case SavingState.Failed: {
      const error = props.saving?.error
      const reason = error instanceof Exception ? error.userMessage : null
      return {
        svg: failedToSaveSvg,
        desc: {
          en: reason == null ? 'Auto-save failed. Retrying…' : `Auto-save failed. Retrying… (${reason.en})`,
          zh: reason == null ? '自动保存失败，将重试…' : `自动保存失败，将重试…（${reason.zh}）`
        }
      }
    }
    default:
      throw new Error('Unknown auto-save state')
  }
})
</script>

<template>
  <div class="h-6 w-6 shrink-0 cursor-default">
    <UITooltip placement="right">
      <template #trigger>
        <!-- eslint-disable vue/no-v-html -->
        <div
          class="auto-save-state-icon flex h-full w-full [&_svg]:block [&_svg]:h-full [&_svg]:w-full"
          role="img"
          :aria-label="i18n.t(icon.desc)"
          :class="icon.stateClass"
          v-html="icon.svg"
        ></div>
        <!-- eslint-enable vue/no-v-html -->
      </template>
      {{ i18n.t(icon.desc) }}
    </UITooltip>
  </div>
</template>

<style scoped>
.auto-save-state-icon.pending :deep(svg) path,
.auto-save-state-icon.saving :deep(svg) path {
  stroke-dasharray: 2;
}

.auto-save-state-icon.saving :deep(svg) path {
  animation: dash 1s linear infinite;
}

@keyframes dash {
  to {
    stroke-dashoffset: 24;
  }
}
</style>
