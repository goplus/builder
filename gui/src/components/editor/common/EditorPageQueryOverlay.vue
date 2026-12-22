<script setup lang="ts">
import { computed } from 'vue'
import type { QueryRet } from '@/utils/query'
import { UIDetailedLoading, UIError } from '@/components/ui'
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'

const props = defineProps<{ query: QueryRet<unknown> }>()
const covered = computed(() => props.query.isLoading.value || props.query.error.value != null)
</script>

<template>
  <div class="relative isolate flex flex-col">
    <div class="relative z-0 min-h-0 flex flex-1 flex-col" :inert="covered">
      <slot />
    </div>
    <EditorPageLayout v-if="covered" class="absolute inset-0 z-20">
      <slot name="overlay-header" />
      <div class="flex flex-1 items-center justify-center" :role="query.error.value != null ? 'alert' : 'status'">
        <UIError v-if="query.error.value != null" :retry="() => query.refetch({ failedOnly: true })">
          {{ $t(query.error.value.userMessage) }}
        </UIError>
        <UIDetailedLoading v-else :percentage="query.progress.value.percentage">
          {{ $t(query.progress.value.desc) }}
        </UIDetailedLoading>
      </div>
    </EditorPageLayout>
  </div>
</template>
