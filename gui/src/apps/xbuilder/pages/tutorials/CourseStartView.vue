<script setup lang="ts">
import type { QueryRet } from '@/utils/query'
import EditorNavbar from '@/components/editor/navbar/EditorNavbar.vue'
import { UIDetailedLoading, UIError } from '@/components/ui'

defineProps<{ query: QueryRet<void> }>()
</script>

<template>
  <section class="h-full w-full flex flex-col bg-grey-300">
    <header class="flex-none">
      <EditorNavbar :project="null" :state="null">
        <template #project-menu />
      </EditorNavbar>
    </header>
    <main class="flex-[1_1_0] flex items-center justify-center">
      <UIDetailedLoading v-if="query.isLoading.value" :percentage="query.progress.value.percentage">
        <span>{{ $t(query.progress.value.desc ?? { zh: '跳转中...', en: 'Redirecting...' }) }}</span>
      </UIDetailedLoading>
      <UIError v-else-if="query.error.value != null" :retry="query.refetch">
        {{ $t(query.error.value.userMessage) }}
      </UIError>
    </main>
  </section>
</template>
