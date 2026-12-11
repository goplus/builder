<script setup lang="ts">
import { computed } from 'vue'
import { ApiException, isQuotaExceededMeta } from '@/apis/common/exception'
import type { PhaseState } from '@/models/game/gen/common'
import { UIError } from '@/components/ui'
import QuotaExceededCountdown from '@/components/common/QuotaExceededCountdown.vue'

export type PhaseStateFailed<R> = Extract<PhaseState<R>, { status: 'failed' }>

const props = defineProps<{
  stateFailed: PhaseStateFailed<unknown>
  back?: (() => void) | null
}>()

const quotaExceededMeta = computed(() => {
  const cause = props.stateFailed.error.cause
  if (cause instanceof ApiException && isQuotaExceededMeta(cause.code, cause.meta)) {
    return cause.meta
  }
  return null
})
</script>

<template>
  <UIError :back="back ?? undefined">
    <div>{{ $t(stateFailed.error.userMessage) }}</div>
    <template v-if="quotaExceededMeta != null" #sub-message>
      <QuotaExceededCountdown :quota-exceeded-meta="quotaExceededMeta" />
    </template>
  </UIError>
</template>
